import { randomUUID } from "node:crypto";
import { hashPassword, parseRegistrationInput } from "../lib/auth.ts";
import { getPool, runMigrations } from "../lib/database.ts";

const input = parseRegistrationInput({
  fullName: process.env.ADMIN_NAME,
  email: process.env.ADMIN_EMAIL,
  password: process.env.ADMIN_PASSWORD,
  passwordConfirmation: process.env.ADMIN_PASSWORD,
});

if (!input) {
  console.error("Cần ADMIN_NAME, ADMIN_EMAIL (@gmail.com) và ADMIN_PASSWORD hợp lệ (mật khẩu tối thiểu 8 ký tự).");
  process.exit(1);
}

let pool;
let failed = false;
try {
  pool = getPool();
  await runMigrations(pool);
  await pool.execute(
    "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'ADMIN', ?)",
    [randomUUID(), input.fullName, input.email, await hashPassword(input.password), Date.now()],
  );
  console.log(`Đã tạo tài khoản quản trị ${input.email}.`);
} catch {
  failed = true;
  console.error("Không thể tạo tài khoản quản trị. Hãy kiểm tra email đã tồn tại hay chưa.");
  process.exitCode = 1;
} finally {
  try {
    await pool?.end();
  } catch {
    if (!failed) {
      console.error("Không thể đóng kết nối cơ sở dữ liệu.");
      process.exitCode = 1;
    }
  }
}
