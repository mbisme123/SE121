import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { testDatabasePath } from "./prepare-test-db.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
if (!existsSync(testDatabasePath)) throw new Error("Chạy npm run db:test:setup trước.");
if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) throw new Error("Chạy npm run build trước khi mở ứng dụng test.");
const child = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url)), "start", "--hostname", "localhost", "--port", "3100"], {
  cwd: root, env: { ...process.env, AUTH_DB_PATH: testDatabasePath, NODE_ENV: "production" }, stdio: "inherit", windowsHide: true,
});
console.log(`Ứng dụng test: http://localhost:3100\nDatabase: ${testDatabasePath}`);
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
