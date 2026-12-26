import test, { after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:net";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is required for order email outbox tests");
}
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

const { getPool } = await import("../../lib/database.ts");
const { hashPassword } = await import("../../lib/auth.ts");
const { createManagedUser, createUser } = await import("../../lib/auth-repository.ts");
const {
  assertSafeSmtpDeliveryTarget,
  isSmtpConfigured,
  loadSmtpConfig,
  sendSmtpMessage,
} = await import("../../lib/mail.ts");
const {
  ORDER_EMAIL_RETRY_DELAYS_MS,
  buildOrderEmailMessageId,
  buildOrderHistoryUrl,
  buildOrderTransactionalEmail,
  nextOrderEmailRetryDelayMs,
  sanitizeOutboxError,
} = await import("../../lib/order-email.ts");
const {
  claimOrderEmailBatch,
  enqueueOrderEmail,
  getOrderEmailOutboxStats,
  orderEmailOutboxRepository,
  requeueFailedOrderEmails,
} = await import("../../lib/order-email-outbox.ts");
const {
  createOrderEmailWorker,
  createSmtpOrderEmailTransport,
} = await import("../../lib/order-email-worker.ts");
const { orderRepository } = await import("../../lib/order-repository.ts");
const { paymentRepository } = await import("../../lib/payment-repository.ts");
const { orderLifecycleRepository } = await import("../../lib/order-lifecycle-repository.ts");
const { OrderLifecycleConflict, OrderLifecycleForbidden } = await import("../../lib/order-lifecycle.ts");

const pool = getPool();
const PRODUCT_ID = "order-email-test-product";
const COLOR_ID = "order-email-test-color-black";
const CUSTOMER_EMAIL = "order.email.customer@gmail.com";
const ADMIN_EMAIL = "order.email.admin@gmail.com";
const TRUSTED_BASE_URL = "https://shop.forme.example";

function decodeQuotedPrintable(input) {
  const unfolded = input.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let i = 0; i < unfolded.length; i += 1) {
    if (unfolded[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function decodeMimeBodies(raw) {
  const boundaryMatch = raw.match(/boundary="?([^"\r\n;]+)"?/i);
  if (!boundaryMatch) return decodeQuotedPrintable(raw);
  const parts = raw.split(`--${boundaryMatch[1]}`).slice(1, -1);
  return parts
    .map((part) => {
      const splitIdx = part.indexOf("\r\n\r\n");
      if (splitIdx === -1) return part;
      const headers = part.slice(0, splitIdx);
      const body = part.slice(splitIdx + 4);
      if (/content-transfer-encoding:\s*base64/i.test(headers)) {
        return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
      }
      if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
        return decodeQuotedPrintable(body);
      }
      return body;
    })
    .join("\n---\n");
}

async function startLocalSmtpCapture() {
  const messages = [];
  const server = createServer((socket) => {
    let buffer = "";
    let inData = false;
    let current = { from: "", to: [], raw: "" };
    socket.write("220 localhost ESMTP forme-order-capture\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf("\r\n.\r\n");
          if (endIdx === -1) break;
          current.raw = buffer.slice(0, endIdx).replace(/\r\n\.\./g, "\r\n.");
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          const messageIdMatch = current.raw.match(/^Message-ID:\s*(.+)$/im);
          messages.push({
            ...current,
            messageId: messageIdMatch?.[1]?.trim() ?? "",
            decoded: decodeMimeBodies(current.raw),
          });
          current = { from: "", to: [], raw: "" };
          socket.write("250 2.0.0 OK captured\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) socket.write("250-localhost\r\n250 8BITMIME\r\n");
        else if (upper.startsWith("HELO")) socket.write("250 localhost\r\n");
        else if (upper.startsWith("MAIL FROM:")) { current.from = line.slice(10).trim(); socket.write("250 OK\r\n"); }
        else if (upper.startsWith("RCPT TO:")) { current.to.push(line.slice(8).trim().replace(/^<|>$/g, "")); socket.write("250 OK\r\n"); }
        else if (upper === "DATA") { inData = true; socket.write("354 End data with <CR><LF>.<CR><LF>\r\n"); }
        else if (upper === "RSET") { current = { from: "", to: [], raw: "" }; socket.write("250 OK\r\n"); }
        else if (upper === "QUIT") { socket.write("221 Bye\r\n"); socket.end(); break; }
        else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    host: "127.0.0.1",
    port: server.address().port,
    messages,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function cleanFixtures() {
  const [users] = await pool.execute(
    "SELECT id FROM users WHERE email IN (?, ?)",
    [CUSTOMER_EMAIL, ADMIN_EMAIL],
  );
  const userIds = users.map((row) => row.id);
  if (userIds.length > 0) {
    const placeholders = userIds.map(() => "?").join(", ");
    const [orders] = await pool.execute(
      `SELECT id FROM orders WHERE user_id IN (${placeholders})`,
      userIds,
    );
    const orderIds = orders.map((row) => row.id);
    if (orderIds.length > 0) {
      const orderPlaceholders = orderIds.map(() => "?").join(", ");
      await pool.execute(`DELETE FROM order_email_outbox WHERE order_id IN (${orderPlaceholders})`, orderIds);
      await pool.execute(`DELETE FROM payment_attempts WHERE order_id IN (${orderPlaceholders})`, orderIds);
      await pool.execute(`DELETE FROM order_lifecycle WHERE order_id IN (${orderPlaceholders})`, orderIds);
      await pool.execute(`DELETE FROM order_items WHERE order_id IN (${orderPlaceholders})`, orderIds);
      await pool.execute(`DELETE FROM orders WHERE id IN (${orderPlaceholders})`, orderIds);
    }
    await pool.execute(`DELETE FROM users WHERE id IN (${placeholders})`, userIds);
  }
  await pool.execute("DELETE FROM inventory WHERE id = ?", [PRODUCT_ID]);
}

async function seedFixtures() {
  await cleanFixtures();
  const passwordHash = await hashPassword("OrderMail123");
  const customer = await createUser({
    fullName: "Nguyễn Khách Hàng",
    email: CUSTOMER_EMAIL,
    passwordHash,
  });
  const admin = await createManagedUser({
    fullName: "Admin Vận Chuyển",
    email: ADMIN_EMAIL,
    passwordHash,
    role: "ADMIN",
    birthDate: "1991-06-15",
    phone: "0901234567",
    address: "12 Nguyễn Huệ, Quận 1",
  });
  await pool.execute(
    `INSERT INTO inventory (id, name, category, gender, quantity, price, fabric, care, search_text)
     VALUES (?, 'Áo sơ mi Linen FORME', 'Áo sơ mi', 'Unisex', 30, 350000, 'Linen', 'Giặt tay', 'ao so mi linen forme')`,
    [PRODUCT_ID],
  );
  await pool.execute(
    `INSERT INTO inventory_colors (id, inventory_id, name, hex, image, quantity, warning_quantity)
     VALUES (?, ?, 'Đen', '#111111', ?, 30, 5)`,
    [COLOR_ID, PRODUCT_ID, Buffer.from([1, 2, 3])],
  );
  await pool.execute(
    `INSERT INTO inventory_color_sizes (color_id, size, quantity, warning_quantity)
     VALUES (?, 'M', 30, 5)`,
    [COLOR_ID],
  );
  return { customer, admin };
}

async function outboxRowsFor(orderId) {
  const [rows] = await pool.execute(
    `SELECT id, order_id AS orderId, event_type AS eventType, status, attempts,
            next_attempt_at AS nextAttemptAt, lease_owner AS leaseOwner,
            lease_expires_at AS leaseExpiresAt, last_error AS lastError, sent_at AS sentAt
     FROM order_email_outbox
     WHERE order_id = ?
     ORDER BY created_at ASC, event_type ASC`,
    [orderId],
  );
  return rows;
}

const smtp = await startLocalSmtpCapture();
const { customer, admin } = await seedFixtures();

after(async () => {
  await cleanFixtures();
  await smtp.close();
  await pool.end();
});

test("order email templates, retry backoff schedule, error sanitization, and test/demo external SMTP guard", async () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map((attempt) => nextOrderEmailRetryDelayMs(attempt)),
    [...ORDER_EMAIL_RETRY_DELAYS_MS, null],
  );

  const sanitized = sanitizeOutboxError(
    new Error("AUTH failed for user@gmail.com password=supersecret mysql://forme:dbpass123@127.0.0.1:3306/forme_dev\r\nline2"),
  );
  assert.equal(sanitized.includes("user@gmail.com"), false);
  assert.equal(sanitized.includes("supersecret"), false);
  assert.equal(sanitized.includes("dbpass123"), false);
  assert.equal(sanitized.includes("\n"), false);

  const externalEnv = {
    SMTP_HOST: "smtp.gmail.com",
    SMTP_PORT: "587",
    SMTP_USER: "sender@gmail.com",
    SMTP_PASS: "app-password",
    SMTP_FROM: "FORME <sender@gmail.com>",
  };
  const externalConfig = loadSmtpConfig(externalEnv);
  assert.equal(
    isSmtpConfigured({ ...externalEnv, NODE_ENV: "development", DATABASE_URL: "mysql://forme:pass@127.0.0.1:3306/forme_dev" }),
    true,
  );
  assert.equal(
    isSmtpConfigured({ ...externalEnv, NODE_ENV: "production", DATABASE_URL: "mysql://forme:pass@127.0.0.1:3306/forme_test" }),
    false,
  );
  assert.equal(
    isSmtpConfigured({ ...externalEnv, NODE_ENV: "production", VNPAY_DEMO: "1", DATABASE_URL: "mysql://forme:pass@127.0.0.1:3306/forme_dev" }),
    false,
  );
  assert.equal(
    isSmtpConfigured({ SMTP_HOST: "127.0.0.1", SMTP_PORT: "1025", SMTP_FROM: "FORME <no-reply@forme.local>", NODE_ENV: "test", DATABASE_URL: "mysql://forme:pass@127.0.0.1:3306/forme_test" }),
    true,
  );
  assert.throws(
    () =>
      assertSafeSmtpDeliveryTarget(externalConfig, {
        DATABASE_URL: "mysql://forme:pass@127.0.0.1:3306/forme_test",
      }),
    /blocked in test or demo/,
  );
  assert.throws(
    () => assertSafeSmtpDeliveryTarget(externalConfig, { NODE_ENV: "test" }),
    /blocked in test or demo/,
  );
  assert.throws(
    () => assertSafeSmtpDeliveryTarget(externalConfig, { VNPAY_DEMO: "1" }),
    /blocked in test or demo/,
  );
  assert.doesNotThrow(() =>
    assertSafeSmtpDeliveryTarget(externalConfig, {
      NODE_ENV: "production",
      DATABASE_URL: "mysql://forme:pass@127.0.0.1:3306/forme_prod",
    }),
  );

  await assert.rejects(
    sendSmtpMessage(
      { to: CUSTOMER_EMAIL, subject: "Test", text: "Test", html: "<p>Test</p>" },
      {
        NODE_ENV: "test",
        DATABASE_URL: process.env.TEST_DATABASE_URL,
        SMTP_HOST: "smtp.gmail.com",
        SMTP_PORT: "587",
        SMTP_USER: "sender@gmail.com",
        SMTP_PASS: "app-password",
        SMTP_FROM: "FORME <sender@gmail.com>",
      },
    ),
    /blocked in test or demo/,
  );

  const snapshot = {
    orderId: "ord-123",
    recipientEmail: CUSTOMER_EMAIL,
    customerName: "Nguyễn <An>",
    shippingName: "Người Nhận",
    paymentMethod: "CASH",
    paymentStatus: "PENDING",
    orderStatus: "PENDING",
    subtotal: 350000,
    shipping: 30000,
    total: 380000,
    createdAt: Date.parse("2026-10-15T10:30:00+07:00"),
    items: [
      { productName: "Áo <Linen>", color: "Đen", size: "M", quantity: 1, unitPrice: 350000 },
    ],
  };

  const codEmail = buildOrderTransactionalEmail({
    snapshot,
    eventType: "ORDER_CONFIRMED_COD",
    ordersUrl: buildOrderHistoryUrl(TRUSTED_BASE_URL),
    messageIdDomain: "forme.example",
  });
  assert.equal(codEmail.subject, "FORME – Đặt hàng thành công");
  assert.equal(codEmail.messageId, buildOrderEmailMessageId("ord-123", "ORDER_CONFIRMED_COD", "forme.example"));
  assert.ok(codEmail.html.includes("Xem lịch sử mua hàng"));
  assert.ok(codEmail.html.includes(`${TRUSTED_BASE_URL}/account/orders`));
  assert.ok(codEmail.html.includes("Áo &lt;Linen&gt;"));
  assert.ok(codEmail.text.includes("ord-123"));
  assert.ok(codEmail.text.includes(`${TRUSTED_BASE_URL}/account/orders`));

  const paidEmail = buildOrderTransactionalEmail({
    snapshot: { ...snapshot, paymentMethod: "VNPAY", paymentStatus: "PAID" },
    eventType: "ORDER_PAID_TRANSFER",
    ordersUrl: buildOrderHistoryUrl(TRUSTED_BASE_URL),
  });
  assert.equal(paidEmail.subject, "FORME – Thanh toán thành công");

  const shippingEmail = buildOrderTransactionalEmail({
    snapshot: { ...snapshot, orderStatus: "SHIPPING" },
    eventType: "ORDER_SHIPPING",
    ordersUrl: buildOrderHistoryUrl(TRUSTED_BASE_URL),
  });
  assert.equal(shippingEmail.subject, "FORME – Đơn hàng đang được vận chuyển");
});

test("COD order enqueues once (idempotent on replay, atomic on rollback), and SHIPPING notifies only on first transition", async () => {
  const smtpEnv = {
    NODE_ENV: "test",
    DATABASE_URL: process.env.TEST_DATABASE_URL,
    APP_BASE_URL: TRUSTED_BASE_URL,
    SMTP_HOST: smtp.host,
    SMTP_PORT: String(smtp.port),
    SMTP_SECURE: "false",
    SMTP_FROM: "FORME <no-reply@forme.example>",
  };
  const worker = createOrderEmailWorker({
    transport: createSmtpOrderEmailTransport(() => smtpEnv),
    baseUrl: () => TRUSTED_BASE_URL,
  });

  const idempotencyKey = randomUUID();
  const orderInput = {
    idempotencyKey,
    paymentMethod: "CASH",
    fullName: "Người Nhận COD",
    phone: "0909999888",
    address: "10 Lê Lợi, Quận 1",
    items: [{ productId: PRODUCT_ID, color: "Đen", size: "M", quantity: 1 }],
  };

  const first = await orderRepository.place(customer.id, orderInput);
  assert.equal(first.replayed, false);
  const replayed = await orderRepository.place(customer.id, orderInput);
  assert.equal(replayed.replayed, true);
  assert.equal(replayed.order.id, first.order.id);

  let rows = await outboxRowsFor(first.order.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].eventType, "ORDER_CONFIRMED_COD");
  assert.equal(rows[0].status, "PENDING");

  // Failed checkout rollback must NOT leave any outbox row.
  const [beforeRollback] = await pool.execute("SELECT COUNT(*) AS count FROM order_email_outbox");
  await assert.rejects(
    orderRepository.place(customer.id, {
      ...orderInput,
      idempotencyKey: randomUUID(),
      items: [{ productId: PRODUCT_ID, color: "Đen", size: "M", quantity: 999 }],
    }),
  );
  const [afterRollback] = await pool.execute("SELECT COUNT(*) AS count FROM order_email_outbox");
  assert.equal(Number(afterRollback[0].count), Number(beforeRollback[0].count));

  const startMessages = smtp.messages.length;
  const sweep1 = await worker.processOnce();
  assert.equal(sweep1.sent, 1);
  assert.equal(smtp.messages.length, startMessages + 1);
  const codCaptured = smtp.messages[smtp.messages.length - 1];
  assert.deepEqual(codCaptured.to, [CUSTOMER_EMAIL]);
  assert.equal(codCaptured.messageId, buildOrderEmailMessageId(first.order.id, "ORDER_CONFIRMED_COD", "forme.example"));
  assert.ok(codCaptured.decoded.includes("Áo sơ mi Linen FORME"));
  assert.ok(codCaptured.decoded.includes("Xem lịch sử mua hàng"));
  assert.ok(codCaptured.decoded.includes(`${TRUSTED_BASE_URL}/account/orders`));

  // Customer cannot move to SHIPPING; CONFIRMED does NOT enqueue shipping email.
  await assert.rejects(
    orderLifecycleRepository.change(customer, first.order.id, { orderStatus: "SHIPPING" }),
    OrderLifecycleForbidden,
  );
  await orderLifecycleRepository.change(admin, first.order.id, { orderStatus: "CONFIRMED" });
  rows = await outboxRowsFor(first.order.id);
  assert.equal(rows.length, 1);

  // Admin moves CONFIRMED -> SHIPPING: creates exactly one ORDER_SHIPPING outbox event.
  await orderLifecycleRepository.change(admin, first.order.id, { orderStatus: "SHIPPING" });
  await orderLifecycleRepository.change(admin, first.order.id, { orderStatus: "SHIPPING" });
  rows = await outboxRowsFor(first.order.id);
  assert.equal(rows.length, 2);
  assert.equal(rows[1].eventType, "ORDER_SHIPPING");
  assert.equal(rows[1].status, "PENDING");

  // DELIVERED and COD recordPayment must NOT enqueue additional emails.
  await orderLifecycleRepository.change(admin, first.order.id, { orderStatus: "DELIVERED" });
  await orderLifecycleRepository.change(admin, first.order.id, { paymentStatus: "PAID" });
  rows = await outboxRowsFor(first.order.id);
  assert.equal(rows.length, 2);

  const sweep2 = await worker.processOnce();
  assert.equal(sweep2.sent, 1);
  const shipCaptured = smtp.messages[smtp.messages.length - 1];
  assert.deepEqual(shipCaptured.to, [CUSTOMER_EMAIL]);
  assert.equal(shipCaptured.messageId, buildOrderEmailMessageId(first.order.id, "ORDER_SHIPPING", "forme.example"));
  assert.ok(shipCaptured.decoded.includes("Đơn hàng đang được vận chuyển"));
});

test("transfer order emails only on first PAID and on SHIPPING (including legacy CONFIRMED transfer), never on unpaid/cancel/expire", async () => {
  const now = Date.now() - 10_000;
  const makeTransfer = async (txnRef) =>
    orderRepository.place(
      customer.id,
      {
        idempotencyKey: randomUUID(),
        paymentMethod: "VNPAY",
        fullName: "Người Nhận CK",
        phone: "0901111222",
        address: "20 Pasteur, Quận 1",
        items: [{ productId: PRODUCT_ID, color: "Đen", size: "M", quantity: 1 }],
      },
      {
        now,
        createPaymentRedirect: ({ now: t }) => ({
          provider: "VNPAY",
          txnRef,
          paymentUrl: `/payment/vnpay/demo?txnRef=${txnRef}`,
          expiresAt: t + 300_000,
        }),
      },
    );

  // 1) Paid transfer -> PAID email + SHIPPING email (direct PENDING+PAID -> SHIPPING).
  const paidRef = `tx-paid-${randomUUID().slice(0, 8)}`;
  const paidPlacement = await makeTransfer(paidRef);
  assert.equal((await outboxRowsFor(paidPlacement.order.id)).length, 0);

  // Unpaid transfer cannot be shipped and creates no outbox row.
  await assert.rejects(
    orderLifecycleRepository.change(admin, paidPlacement.order.id, { orderStatus: "SHIPPING" }),
    OrderLifecycleConflict,
  );
  assert.equal((await outboxRowsFor(paidPlacement.order.id)).length, 0);

  // Concurrent double confirm on the same transfer order produces exactly 1 PAID transition & 1 outbox row.
  const [paidA, paidB] = await Promise.all([
    paymentRepository.resolveDemo({ txnRef: paidRef, action: "confirm", ownerId: customer.id }, () => now + 5_000),
    paymentRepository.resolveDemo({ txnRef: paidRef, action: "confirm", ownerId: customer.id }, () => now + 5_000),
  ]);
  assert.equal([paidA, paidB].filter((r) => r.kind === "completed" && r.changed).length, 1);

  // Repeat confirm must not enqueue again.
  const paid2 = await paymentRepository.resolveDemo(
    { txnRef: paidRef, action: "confirm", ownerId: customer.id },
    () => now + 6_000,
  );
  assert.equal(paid2.changed, false);

  let rows = await outboxRowsFor(paidPlacement.order.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].eventType, "ORDER_PAID_TRANSFER");

  await orderLifecycleRepository.change(admin, paidPlacement.order.id, { orderStatus: "SHIPPING" });
  rows = await outboxRowsFor(paidPlacement.order.id);
  assert.equal(rows.length, 2);
  assert.deepEqual(
    rows.map((row) => row.eventType).sort(),
    ["ORDER_PAID_TRANSFER", "ORDER_SHIPPING"],
  );

  // 2) Cancelled and expired transfer orders create 0 outbox rows.
  const cancelRef = `tx-cancel-${randomUUID().slice(0, 8)}`;
  const cancelPlacement = await makeTransfer(cancelRef);
  await paymentRepository.resolveDemo({ txnRef: cancelRef, action: "cancel", ownerId: customer.id }, () => now + 5_000);
  assert.equal((await outboxRowsFor(cancelPlacement.order.id)).length, 0);

  const expireRef = `tx-expire-${randomUUID().slice(0, 8)}`;
  const expirePlacement = await makeTransfer(expireRef);
  await paymentRepository.resolveDemo({ txnRef: expireRef, action: "expire" }, () => now + 400_000);
  assert.equal((await outboxRowsFor(expirePlacement.order.id)).length, 0);

  // 3) Legacy CONFIRMED + PAID transfer order (no purchase backfill) still enqueues ORDER_SHIPPING.
  const legacyOrderId = `legacy-transfer-${randomUUID().slice(0, 8)}`;
  await pool.execute(
    `INSERT INTO orders (id, user_id, idempotency_key, request_hash, full_name, phone, address,
       payment_method, payment_status, paid_at, subtotal, shipping, total, created_at)
     VALUES (?, ?, ?, ?, 'Khách Legacy', '0903333444', '30 Hai Bà Trưng', 'VNPAY', 'PAID', ?, 350000, 30000, 380000, ?)`,
    [legacyOrderId, customer.id, legacyOrderId, createHash("sha256").update(legacyOrderId).digest("hex"), now, now],
  );
  await pool.execute(
    `INSERT INTO order_items (order_id, product_id, product_name, color, size, quantity, unit_price)
     VALUES (?, ?, 'Áo sơ mi Linen FORME', 'Đen', 'M', 1, 350000)`,
    [legacyOrderId, PRODUCT_ID],
  );
  await pool.execute(
    `INSERT INTO order_lifecycle (order_id, status, updated_at, updated_by, updated_source)
     VALUES (?, 'CONFIRMED', ?, ?, 'USER')`,
    [legacyOrderId, now, admin.id],
  );
  assert.equal((await outboxRowsFor(legacyOrderId)).length, 0);
  await orderLifecycleRepository.change(admin, legacyOrderId, { orderStatus: "SHIPPING" });
  const legacyRows = await outboxRowsFor(legacyOrderId);
  assert.equal(legacyRows.length, 1);
  assert.equal(legacyRows[0].eventType, "ORDER_SHIPPING");
});

test("concurrent worker claims are disjoint, retries follow 1/5/15/60m -> FAILED, manual requeue & expired lease recover cleanly", async () => {
  // Drain any previous pending rows first so counts are deterministic.
  const drainWorker = createOrderEmailWorker({
    transport: { async send() {}, domain: () => "forme.example" },
    baseUrl: () => TRUSTED_BASE_URL,
  });
  while ((await drainWorker.processOnce(50)).claimed > 0) {}

  // Create 4 orders for concurrent SKIP LOCKED claiming test.
  const orderIds = [];
  for (let i = 0; i < 4; i += 1) {
    const placed = await orderRepository.place(customer.id, {
      idempotencyKey: randomUUID(),
      paymentMethod: "CASH",
      fullName: `Khách Song Song ${i}`,
      phone: "0905555666",
      address: "40 Đồng Khởi, Quận 1",
      items: [{ productId: PRODUCT_ID, color: "Đen", size: "M", quantity: 1 }],
    });
    orderIds.push(placed.order.id);
  }

  const t0 = Date.now() + 1_000;
  const [batchA, batchB] = await Promise.all([
    claimOrderEmailBatch({ workerId: "worker-A", limit: 2, now: t0, leaseMs: 60_000 }),
    claimOrderEmailBatch({ workerId: "worker-B", limit: 2, now: t0, leaseMs: 60_000 }),
  ]);
  assert.equal(batchA.length, 2);
  assert.equal(batchB.length, 2);
  const claimedIds = new Set([...batchA, ...batchB].map((item) => item.id));
  assert.equal(claimedIds.size, 4);

  // Simulate worker crash: rows remain PROCESSING until lease expires at t0 + 60_000.
  const beforeExpiry = await claimOrderEmailBatch({ workerId: "worker-C", limit: 10, now: t0 + 30_000 });
  assert.equal(beforeExpiry.length, 0);

  const afterExpiry = await claimOrderEmailBatch({ workerId: "worker-C", limit: 10, now: t0 + 61_000 });
  assert.equal(afterExpiry.length, 4);
  // Stale worker-A/worker-B cannot mark SENT or FAILED after worker-C took over the lease.
  assert.equal(
    await orderEmailOutboxRepository.markSent({ id: batchA[0].id, workerId: "worker-A", now: t0 + 61_500 }),
    false,
  );
  assert.equal(
    await orderEmailOutboxRepository.markFailure({
      id: batchA[0].id,
      workerId: "worker-A",
      previousAttempts: 0,
      errorSummary: "stale error",
      now: t0 + 61_500,
    }),
    "LOST_LEASE",
  );
  for (const item of afterExpiry) {
    assert.equal(await orderEmailOutboxRepository.markSent({ id: item.id, workerId: "worker-C", now: t0 + 61_000 }), true);
  }

  // Test retry schedule 1m -> 5m -> 15m -> 60m -> FAILED, then manual requeue recovery.
  const retryOrder = await orderRepository.place(customer.id, {
    idempotencyKey: randomUUID(),
    paymentMethod: "CASH",
    fullName: "Khách Retry SMTP",
    phone: "0907777888",
    address: "50 Lý Tự Trọng, Quận 1",
    items: [{ productId: PRODUCT_ID, color: "Đen", size: "M", quantity: 1 }],
  });

  let clock = Date.now() + 2_000;
  let shouldFail = true;
  const sentTo = [];
  const flakyWorker = createOrderEmailWorker({
    transport: {
      async send(msg) {
        if (shouldFail) throw new Error("ECONNRESET: SMTP down for secret@gmail.com password=xyz");
        sentTo.push(msg.to);
      },
      domain: () => "forme.example",
    },
    baseUrl: () => TRUSTED_BASE_URL,
    now: () => clock,
    workerId: "worker-retry",
  });

  for (let i = 0; i < ORDER_EMAIL_RETRY_DELAYS_MS.length; i += 1) {
    const res = await flakyWorker.processOnce();
    assert.equal(res.retried, 1);
    const [row] = await outboxRowsFor(retryOrder.order.id);
    assert.equal(row.status, "PENDING");
    assert.equal(Number(row.attempts), i + 1);
    assert.equal(Number(row.nextAttemptAt), clock + ORDER_EMAIL_RETRY_DELAYS_MS[i]);
    assert.equal(row.lastError.includes("secret@gmail.com"), false);
    assert.equal(row.lastError.includes("xyz"), false);

    // Not due yet 1s before retry time.
    clock += ORDER_EMAIL_RETRY_DELAYS_MS[i] - 1_000;
    assert.equal((await flakyWorker.processOnce()).claimed, 0);
    clock += 1_000;
  }

  // 5th failure exhausts retries and marks FAILED.
  const finalFail = await flakyWorker.processOnce();
  assert.equal(finalFail.failed, 1);
  let [failedRow] = await outboxRowsFor(retryOrder.order.id);
  assert.equal(failedRow.status, "FAILED");
  assert.equal(Number(failedRow.attempts), 5);
  assert.ok((await getOrderEmailOutboxStats()).FAILED >= 1);

  // Manual operational retry resets FAILED -> PENDING and succeeds once SMTP recovers.
  const requeued = await requeueFailedOrderEmails({ orderId: retryOrder.order.id, now: clock });
  assert.equal(requeued, 1);
  shouldFail = false;
  const recovered = await flakyWorker.processOnce();
  assert.equal(recovered.sent, 1);
  assert.deepEqual(sentTo, [CUSTOMER_EMAIL]);
  [failedRow] = await outboxRowsFor(retryOrder.order.id);
  assert.equal(failedRow.status, "SENT");
  assert.equal(failedRow.lastError, null);
});
