import { randomUUID } from "node:crypto";
import { hashPassword, parseRegistrationInput } from "../lib/auth.ts";
import { getDatabase } from "../lib/auth-server.ts";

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

try {
  getDatabase()
    .prepare(
      "INSERT INTO users (id, full_name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'ADMIN', ?)",
    )
    .run(randomUUID(), input.fullName, input.email, await hashPassword(input.password), Date.now());
  console.log(`Đã tạo tài khoản quản trị ${input.email}.`);
} catch {
  console.error("Không thể tạo tài khoản quản trị. Hãy kiểm tra email đã tồn tại hay chưa.");
  process.exit(1);
}
