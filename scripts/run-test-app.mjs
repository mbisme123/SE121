import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { networkInterfaces } from "node:os";
import { requireTestDatabaseUrl } from "./prepare-test-db.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const testDatabaseUrl = requireTestDatabaseUrl();
if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) throw new Error("Chạy npm run build trước khi mở ứng dụng test.");
const demo = process.argv.includes("--vnpay-demo");
if (demo && (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(testDatabaseUrl).hostname) || !decodeURIComponent(new URL(testDatabaseUrl).pathname.slice(1)).endsWith('_test'))) throw new Error('Chế độ trình diễn chỉ chạy với cơ sở dữ liệu _test trên máy này.');
const fakeVnpay = (demo || process.env.TEST_VNPAY_FIXTURES === "1") ? {
  VNPAY_TMN_CODE: "TEST1234", VNPAY_HASH_SECRET: "test-only-secret",
  VNPAY_PAYMENT_URL: "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html",
  VNPAY_RETURN_URL: "https://example.test/payment/vnpay/return", VNPAY_SERVER_IP: "127.0.0.1",
  PAYMENT_CRON_SECRET: "test-cron-secret",
} : {};
const lanAddress=Object.values(networkInterfaces()).flat().find(entry=>entry?.family==='IPv4'&&!entry.internal&&(entry.address.startsWith('10.')||entry.address.startsWith('192.168.')||/^172\.(?:1[6-9]|2\d|3[01])\./.test(entry.address)))?.address;
const publicOrigin=demo && lanAddress ? `http://${lanAddress}:3100` : '';
const appHostname=demo&&lanAddress?lanAddress:'localhost';
const child = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "start", "--hostname", appHostname, "--port", "3100"], {
  cwd: root,
  env: { ...process.env, ...fakeVnpay, VNPAY_DEMO: demo ? "1" : "0", VNPAY_DEMO_PUBLIC_ORIGIN: publicOrigin, DATABASE_URL: testDatabaseUrl, NODE_ENV: "production" },
  stdio: "inherit",
  windowsHide: true,
});
console.log(`Ứng dụng test: http://${appHostname}:3100\nDatabase: ${new URL(testDatabaseUrl).pathname.slice(1)}`);
if (demo) console.log("Thanh toán VNPay giả lập: không có giao dịch tiền thật.");
if (demo) console.log(publicOrigin ? `Điện thoại cùng Wi-Fi: ${publicOrigin}` : 'Không tìm thấy địa chỉ Wi-Fi/LAN riêng; QR điện thoại sẽ không khả dụng.');
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
