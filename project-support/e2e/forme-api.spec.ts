import { expect, request as apiRequest, test, type APIRequestContext } from "@playwright/test";

const baseUrl = process.env.TEST_BASE_URL || "http://localhost:3100";
const customer = { email: "test.customer1@gmail.com", password: "12345678" };
const otherCustomer = { email: "test.customer2@gmail.com", password: "12345678" };
const admin = { email: "test.admin@gmail.com", password: "12345678" };

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ browserName }) => {
  test.skip(browserName !== "chromium", "Suite API dùng database TEST dùng chung; chạy với project chromium.");
});

async function login(request: APIRequestContext, account: typeof customer) {
  const response = await request.post(`${baseUrl}/api/auth/login`, {
    data: account,
    headers: { Origin: baseUrl },
  });
  await expect(response).toBeOK();
  return response;
}

test("TC-TK-001, TC-TK-002, TC-PQ-010: đăng ký chuẩn hóa và giữ CUSTOMER", async ({ request }) => {
  const email = `qa.playwright.${Date.now()}@gmail.com`;
  const response = await request.post(`${baseUrl}/api/auth/register`, {
    data: { fullName: "  Nguyễn QA  ", email: `  ${email.toUpperCase()}  `, password: "QaTest!2026", passwordConfirmation: "QaTest!2026", role: "ADMIN" },
    headers: { Origin: baseUrl },
  });
  expect(response.status()).toBe(201);
  const body = await response.json();
  expect(body.data.user).toEqual(expect.objectContaining({ fullName: "Nguyễn QA", email, role: "CUSTOMER" }));
  expect(Object.keys(body.data.user).sort()).toEqual(["email", "fullName", "id", "role"]);
  const cookie = response.headers()["set-cookie"];
  expect(cookie).toContain("forme_session=");
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  expect(cookie).toMatch(/Path=\//i);
});

test("TC-TK-003, TC-TK-004, TC-TK-005, TC-TK-007, TC-TK-008, TC-TK-011, TC-TK-015, TC-TK-019: auth từ chối input sai", async ({ request }) => {
  const valid = { fullName: "Nguyễn QA", email: `qa.validation.${Date.now()}@gmail.com`, password: "QaTest!2026", passwordConfirmation: "QaTest!2026" };
  for (const input of [
    { ...valid, fullName: "" }, { ...valid, fullName: "A" }, { ...valid, fullName: "A".repeat(101) },
    { ...valid, email: "qa@example.com" }, { ...valid, email: "qa@@gmail.com" }, { ...valid, password: "short", passwordConfirmation: "short" },
    { ...valid, password: "QaTest!2026", passwordConfirmation: "QaTest!2027" },
  ]) expect((await request.post(`${baseUrl}/api/auth/register`, { data: input, headers: { Origin: baseUrl } })).status()).toBe(422);
  const wrongPassword = await request.post(`${baseUrl}/api/auth/login`, { data: { email: customer.email, password: "WrongPass!2026" }, headers: { Origin: baseUrl } });
  const absent = await request.post(`${baseUrl}/api/auth/login`, { data: { email: "absent.playwright@gmail.com", password: "WrongPass!2026" }, headers: { Origin: baseUrl } });
  expect(wrongPassword.status()).toBe(401);
  expect(await wrongPassword.json()).toEqual(await absent.json());
});

test("TC-TK-025: cookie phiên giả không được xác thực", async ({ request }) => {
  await login(request, customer);
  const authenticated = await request.get(`${baseUrl}/api/auth/session`);
  expect(authenticated.status()).toBe(200);
  expect((await authenticated.json()).data.user.email).toBe(customer.email);
  expect(authenticated.headers()["cache-control"]).toContain("no-store");
  const fake = await request.get(`${baseUrl}/api/auth/session`, { headers: { Cookie: "forme_session=not-a-real-token" } });
  expect((await fake.json()).data.user).toBeNull();
  expect((await request.post(`${baseUrl}/api/auth/logout`, { headers: { Origin: baseUrl } })).status()).toBe(200);
  expect((await (await request.get(`${baseUrl}/api/auth/session`)).json()).data.user).toBeNull();
});

test("TC-LS-001, TC-LS-002, TC-LS-035: lịch sử chỉ trả đơn thuộc khách và không lộ dữ liệu nội bộ", async ({ request }) => {
  await login(request, customer);
  const list = await request.get(`${baseUrl}/api/orders`);
  expect(list.status()).toBe(200);
  expect(list.headers()["cache-control"]).toContain("no-store");
  const data = await list.json();
  expect(data.data.orders).toHaveLength(20);
  const own = data.data.orders[0];
  const detail = await request.get(`${baseUrl}/api/orders/${own.id}`);
  expect(detail.status()).toBe(200);
  const serialized = JSON.stringify(await detail.json());
  for (const secret of ["password", "token", "request_hash", "idempotency", "cost", "profit"]) expect(serialized).not.toContain(secret);
  await login(request, otherCustomer);
  expect((await request.get(`${baseUrl}/api/orders/${own.id}`)).status()).toBe(404);
  await login(request, customer);
  for (const query of ["?from=2026-02-30", "?from=2026-10-15&to=2026-10-14", "?page=0", "?page=1.5", "?page=1&page=2", "?customerId=x", "?unknown=1"]) expect((await request.get(`${baseUrl}/api/orders${query}`)).status()).toBe(422);
  expect((await request.get(`${baseUrl}/api/orders/${own.id}?page=1`)).status()).toBe(422);
});

test("TC-LS-025, TC-PQ-013: phân trang lịch sử và GET không cần Origin", async ({ request }) => {
  await login(request, customer);
  const first = await (await request.get(`${baseUrl}/api/orders?page=1`)).json();
  const second = await (await request.get(`${baseUrl}/api/orders?page=2`)).json();
  expect([first.data.orders.length, second.data.orders.length]).toEqual([20, 1]);
  expect(new Set([...first.data.orders, ...second.data.orders].map((order: { id: string }) => order.id)).size).toBe(21);
  expect((await request.get(`${baseUrl}/api/orders?page=3`)).status()).toBe(200);
  await login(request, admin);
  expect((await request.get(`${baseUrl}/api/orders`)).status()).toBe(403);
  expect((await request.get(`${baseUrl}/api/admin/orders`)).status()).toBe(200);
  const anonymous = await apiRequest.newContext();
  try {
    expect((await anonymous.get(`${baseUrl}/api/orders`)).status()).toBe(401);
    expect((await anonymous.get(`${baseUrl}/api/admin/orders`)).status()).toBe(401);
  } finally { await anonymous.dispose(); }
});

test("TC-DH-001, TC-DH-004, TC-DH-012, TC-DH-015, TC-PQ-011: đặt COD cần CUSTOMER, Origin hợp lệ và payload hợp lệ", async ({ request }) => {
  const item = { productId: "test-product-01", color: "Trắng", size: "S", quantity: 1 };
  const order = { idempotencyKey: crypto.randomUUID(), paymentMethod: "CASH", fullName: "Người nhận Playwright", phone: "0901234567", address: "12 Nguyễn Trãi, TP.HCM", items: [item] };
  const anonymous = await apiRequest.newContext();
  try { expect((await anonymous.post(`${baseUrl}/api/orders`, { data: order, headers: { Origin: baseUrl } })).status()).toBe(401); } finally { await anonymous.dispose(); }
  await login(request, admin);
  expect((await request.post(`${baseUrl}/api/orders`, { data: order, headers: { Origin: baseUrl } })).status()).toBe(403);
  await login(request, customer);
  expect((await request.post(`${baseUrl}/api/orders`, { data: order, headers: { Origin: "https://qa-other.example" } })).status()).toBe(403);
  expect((await request.post(`${baseUrl}/api/orders`, { data: { ...order, items: [] }, headers: { Origin: baseUrl } })).status()).toBe(422);
});

test("TC-KHO-006, TC-KHO-007, TC-KHO-008, TC-PQ-003, TC-PQ-004: kho kiểm tra quyền và query", async ({ request }) => {
  const anonymous = await apiRequest.newContext();
  try { expect((await anonymous.get(`${baseUrl}/api/admin/inventory`)).status()).toBe(401); } finally { await anonymous.dispose(); }
  await login(request, customer);
  expect((await request.get(`${baseUrl}/api/admin/inventory`)).status()).toBe(403);
  await login(request, admin);
  const empty = await request.get(`${baseUrl}/api/admin/inventory?q=QA_KHONG_CO`);
  expect(empty.status()).toBe(200);
  expect((await empty.json()).data).toMatchObject({ items: [], total: 0, totalPages: 1 });
  for (const query of [`?q=${"a".repeat(101)}`, "?page=0", "?page=1.5", "?page=abc", "?page=1000001"]) expect((await request.get(`${baseUrl}/api/admin/inventory${query}`)).status()).toBe(422);
});
