import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { randomBytes } from "node:crypto";
import { requireTestDatabaseUrl } from "./prepare-test-db.mjs";
import { selectDemoLanAddress } from "../lib/vnpay-demo.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const testDatabaseUrl = requireTestDatabaseUrl();
if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
  throw new Error("Chạy npm run build trước khi mở ứng dụng test.");
}

const demo = process.argv.includes("--vnpay-demo");
const lanMode = demo && (process.argv.includes("--lan") || process.env.VNPAY_DEMO_LAN === "1");
if (
  demo &&
  (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(testDatabaseUrl).hostname) ||
    !decodeURIComponent(new URL(testDatabaseUrl).pathname.slice(1)).endsWith("_test"))
) {
  throw new Error("Chế độ trình diễn chỉ chạy với cơ sở dữ liệu _test trên máy này.");
}

const lanCandidates = lanMode
  ? Object.values(networkInterfaces())
      .flat()
      .filter(entry => entry?.family === "IPv4" && !entry.internal)
      .map(entry => entry.address)
  : [];
const lanAddress = lanMode ? selectDemoLanAddress(lanCandidates, process.env.VNPAY_DEMO_LAN_ADDRESS) : undefined;
if (lanMode && !lanAddress) {
  throw new Error("Không tìm thấy địa chỉ Wi-Fi/LAN riêng hợp lệ cho chế độ --lan.");
}

const publicOrigin = lanMode && lanAddress ? `http://${lanAddress}:3100` : "";
const scanSecret = demo ? randomBytes(32).toString("base64url") : "";
const appHostname = lanMode && lanAddress ? lanAddress : "localhost";
const childEnv = {
  ...process.env,
  VNPAY_DEMO: demo ? "1" : "0",
  VNPAY_DEMO_PUBLIC_ORIGIN: publicOrigin,
  VNPAY_DEMO_SCAN_SECRET: scanSecret,
  DATABASE_URL: testDatabaseUrl,
  NODE_ENV: "production",
};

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
  [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "start", "--hostname", appHostname, "--port", "3100"],
  {
    cwd: root,
    env: childEnv,
    stdio: "inherit",
    windowsHide: true,
  },
);

console.log(`Ứng dụng test: http://${appHostname}:3100\nDatabase: ${new URL(testDatabaseUrl).pathname.slice(1)}`);
if (demo) {
  console.log(`Chuyển khoản giả lập (${lanMode ? "LAN" : "localhost"}). Không có giao dịch tiền thật.`);
  if (lanMode && publicOrigin) {
    console.log(`Điện thoại cùng Wi-Fi: ${publicOrigin}`);
    if (lanCandidates.filter(address => address !== lanAddress).length) {
      console.log(
        `Các địa chỉ mạng khác: ${lanCandidates.filter(address => address !== lanAddress).join(", ")}. Đặt VNPAY_DEMO_LAN_ADDRESS để chọn địa chỉ khác.`,
      );
    }
  } else {
    console.log("Mặc định chạy trên localhost. Thêm -- --lan để bật quét QR qua điện thoại cùng Wi-Fi.");
  }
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
