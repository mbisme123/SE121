import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getPool } from "../lib/database.ts";
import {
  ORDER_EMAIL_POLL_INTERVAL_MS,
  isOrderEmailEventType,
  sanitizeOutboxError,
} from "../lib/order-email.ts";
import { orderEmailOutboxRepository } from "../lib/order-email-outbox.ts";
import { createOrderEmailWorker } from "../lib/order-email-worker.ts";

function parseArgs(argv) {
  const options = {
    once: false,
    status: false,
    retryFailed: false,
    id: undefined,
    orderId: undefined,
    eventType: undefined,
    batchSize: 10,
    intervalMs: Number(process.env.ORDER_EMAIL_POLL_INTERVAL_MS || ORDER_EMAIL_POLL_INTERVAL_MS),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--once") options.once = true;
    else if (arg === "--status") options.status = true;
    else if (arg === "--retry-failed") options.retryFailed = true;
    else if (arg === "--id") options.id = argv[++i];
    else if (arg === "--order-id") options.orderId = argv[++i];
    else if (arg === "--event-type") options.eventType = argv[++i];
    else if (arg === "--batch-size") options.batchSize = Number(argv[++i]);
    else if (arg === "--interval-ms") options.intervalMs = Number(argv[++i]);
    else throw new Error(`Unknown argument: ${arg}`);
  }

  if (options.eventType !== undefined && !isOrderEmailEventType(options.eventType)) {
    throw new Error("Invalid --event-type (expected ORDER_CONFIRMED_COD, ORDER_PAID_TRANSFER, or ORDER_SHIPPING)");
  }
  if (!Number.isInteger(options.batchSize) || options.batchSize < 1 || options.batchSize > 50) {
    throw new Error("Invalid --batch-size (expected integer 1..50)");
  }
  if (!Number.isFinite(options.intervalMs) || options.intervalMs < 1_000 || options.intervalMs > 300_000) {
    throw new Error("Invalid --interval-ms (expected 1000..300000)");
  }
  return options;
}

export async function runWorkerCli(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);

  if (options.status) {
    const stats = await orderEmailOutboxRepository.stats();
    console.log(JSON.stringify({ stats }, null, 2));
    return;
  }

  if (options.retryFailed) {
    const requeued = await orderEmailOutboxRepository.requeueFailed({
      id: options.id,
      orderId: options.orderId,
      eventType: options.eventType,
    });
    console.log(JSON.stringify({ requeued }, null, 2));
    return;
  }

  const worker = createOrderEmailWorker({ batchSize: options.batchSize });

  if (options.once) {
    const summary = await worker.processOnce(options.batchSize);
    console.log(JSON.stringify({ workerId: worker.workerId, ...summary }, null, 2));
    return;
  }

  let stopping = false;
  let timer = null;
  let inFlight = null;

  const stop = () => {
    stopping = true;
    if (timer) clearTimeout(timer);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  console.log(
    JSON.stringify({
      event: "order_email_worker_started",
      workerId: worker.workerId,
      intervalMs: options.intervalMs,
      batchSize: options.batchSize,
    }),
  );

  try {
    while (!stopping) {
      inFlight = worker
        .processOnce(options.batchSize)
        .then((summary) => {
          if (summary.claimed > 0) {
            console.log(JSON.stringify({ event: "order_email_sweep", workerId: worker.workerId, ...summary }));
          }
        })
        .catch((cause) => {
          console.error(
            JSON.stringify({
              event: "order_email_sweep_error",
              workerId: worker.workerId,
              error: sanitizeOutboxError(cause),
            }),
          );
        });
      await inFlight;
      inFlight = null;
      if (stopping) break;
      await new Promise((resolveWait) => {
        timer = setTimeout(resolveWait, options.intervalMs);
      });
      timer = null;
    }
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    if (inFlight) await inFlight;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await runWorkerCli();
  } catch (cause) {
    console.error(sanitizeOutboxError(cause));
    process.exitCode = 1;
  } finally {
    await getPool().end().catch(() => {});
  }
}
