import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isVnpayDemo } from "../lib/vnpay-demo.ts";
import { requireTestDatabaseUrl } from "./prepare-test-db.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
if (process.argv.includes("--lan")) {
  throw new Error("Tùy chọn --lan đã bị gỡ. Chạy npm run demo:vnpay để xác nhận thanh toán trên localhost.");
}

const testDatabaseUrl = requireTestDatabaseUrl();
if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
  throw new Error("Chạy npm run build trước khi mở ứng dụng test.");
}

const demo = process.argv.includes("--vnpay-demo");
const port = process.env.PORT || "3100";
const childEnv = {
  ...process.env,
  VNPAY_DEMO: demo ? "1" : "0",
  DATABASE_URL: testDatabaseUrl,
  NODE_ENV: "production",
};
if (demo && !isVnpayDemo(childEnv)) {
  throw new Error("Chế độ trình diễn chỉ chạy với cơ sở dữ liệu MySQL _test trên máy này.");
}

let stopSweeper = async () => {};
if (demo) {
  process.env.DATABASE_URL = testDatabaseUrl;
  const [{ sweepExpiredDemoPayments }, { getPool }] = await Promise.all([
    import("../lib/vnpay-demo-payment.ts"),
    import("../lib/database.ts"),
  ]);
  let inFlight = null;
  let stopped = false;
  const runSweep = (maxBatches) => {
    if (stopped || inFlight) return inFlight;
    inFlight = sweepExpiredDemoPayments({ env: childEnv, batchSize: 10, maxBatches })
      .catch(cause => {
        console.error("Demo expiry sweep error:", cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
  await runSweep(10);
  const sweepTimer = setInterval(() => {
    void runSweep(2);
  }, 3_000);
  sweepTimer.unref?.();
  stopSweeper = async () => {
    if (stopped) return;
    stopped = true;
    clearInterval(sweepTimer);
    if (inFlight) await inFlight;
    await getPool().end().catch(() => {});
  };
}

const child = spawn(
  process.execPath,
  [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "start", "--hostname", "localhost", "--port", port],
  {
    cwd: root,
    env: childEnv,
    stdio: "inherit",
    windowsHide: true,
  },
);

console.log(`Ứng dụng test: http://localhost:${port}\nDatabase: ${new URL(testDatabaseUrl).pathname.slice(1)}`);
if (demo) {
  console.log("Chuyển khoản giả lập (localhost). Bấm Xác nhận thanh toán trên màn hình demo.");
}

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  child.kill(signal);
  await stopSweeper();
}

process.on("SIGINT", () => { void shutdown("SIGINT"); });
process.on("SIGTERM", () => { void shutdown("SIGTERM"); });
child.on("error", async error => {
  console.error(error.message);
  await stopSweeper();
  process.exitCode = 1;
});
child.on("exit", async code => {
  await stopSweeper();
  process.exitCode = code ?? 1;
});
