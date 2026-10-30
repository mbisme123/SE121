import test from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  parseLoginInput,
  parseManagedUserInput,
  parseRegistrationInput,
  validateRegistration,
  verifyPassword,
} from "../../lib/auth.ts";

test("registration rejects different passwords", () => {
  assert.equal(
    validateRegistration("Matkhau123", "Matkhau456"),
    "Mật khẩu xác nhận chưa trùng khớp.",
  );
});

test("registration accepts matching passwords", () => {
  assert.equal(validateRegistration("Matkhau123", "Matkhau123"), "");
});

test("registration validates the boundary and never accepts a client role", () => {
  assert.deepEqual(
    parseRegistrationInput({
      fullName: "  Nguyễn Minh An  ",
      email: "  AN@gmail.com ",
      password: "một mật khẩu rất dài",
      passwordConfirmation: "một mật khẩu rất dài",
      role: "ADMIN",
    }),
    {
      fullName: "Nguyễn Minh An",
      email: "an@gmail.com",
      password: "một mật khẩu rất dài",
    },
  );
  assert.equal(parseRegistrationInput({ email: "bad", password: "short" }), null);
  assert.equal(parseLoginInput({ email: "bad", password: "whatever" }), null);
});

test("admin account input requires a real past birth date, phone and address", () => {
  const input = {
    fullName: "Nguyễn Minh An",
    email: "ADMIN@gmail.com",
    password: "một mật khẩu rất dài",
    passwordConfirmation: "một mật khẩu rất dài",
    role: "ADMIN",
    birthDate: "1995-05-20",
    phone: "090 123 4567",
    address: "12 Nguyễn Huệ, TP. Hồ Chí Minh",
  };
  assert.deepEqual(parseManagedUserInput(input), {
    fullName: input.fullName,
    email: "admin@gmail.com",
    password: input.password,
    role: "ADMIN",
    birthDate: input.birthDate,
    phone: "0901234567",
    address: input.address,
  });
  assert.equal(parseManagedUserInput({ ...input, birthDate: "2026-02-30" }), null);
  assert.equal(parseManagedUserInput({ ...input, phone: "not-a-phone" }), null);
  assert.equal(parseManagedUserInput({ ...input, address: "a" }), null);
  assert.equal(parseManagedUserInput({ ...input, role: "SUPER_ADMIN" }), null);
  assert.equal(parseManagedUserInput({ ...input, role: "CUSTOMER" }).role, "CUSTOMER");
});

test("all account flows require Gmail and passwords of at least eight characters", () => {
  const input = {
    fullName: "Tài Khoản Mẫu",
    email: "  DEMO@GMAIL.COM  ",
    password: "12345678",
    passwordConfirmation: "12345678",
    role: "CUSTOMER",
  };
  assert.equal(parseRegistrationInput(input).email, "demo@gmail.com");
  assert.equal(parseManagedUserInput(input).password, "12345678");
  assert.equal(parseLoginInput(input).password, "12345678");
  for (const parser of [parseRegistrationInput, parseManagedUserInput, parseLoginInput]) {
    for (const email of ["demo@yahoo.com", "demo@gmail.com.evil.test", "demo@notgmail.com", "demo@@gmail.com"])
      assert.equal(parser({ ...input, email }), null);
    assert.equal(parser({ ...input, password: "1234567", passwordConfirmation: "1234567" }), null);
    assert.equal(parser({ ...input, password: "a".repeat(129), passwordConfirmation: "a".repeat(129) }), null);
  }
});

test("password hashes are salted and verifiable without storing plaintext", async () => {
  const password = "Mật khẩu đủ dài 2026";
  const first = await hashPassword(password);
  const second = await hashPassword(password);

  assert.notEqual(first, second);
  assert.equal(first.includes(password), false);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword("sai mật khẩu", first), false);
  assert.equal(await verifyPassword(password, "malformed"), false);
});
