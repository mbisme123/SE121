import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateRegistration,
} from "./password-policy.ts";
export { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validateRegistration };
const EMAIL = /^[^\s@]+@gmail\.com$/;
const SCRYPT_N = 2 ** 15;
const SCRYPT_R = 8;
const SCRYPT_P = 3;

export type Role = "CUSTOMER" | "ADMIN";

export type PublicUser = {
  id: string;
  fullName: string;
  email: string;
  role: Role;
};

export function parseRegistrationInput(value: unknown) {
  if (!isRecord(value)) return null;
  const fullName = typeof value.fullName === "string" ? value.fullName.trim() : "";
  const email = normalizeEmail(value.email);
  const password = typeof value.password === "string" ? value.password : "";
  const confirmation =
    typeof value.passwordConfirmation === "string" ? value.passwordConfirmation : "";

  if (
    fullName.length < 2 ||
    fullName.length > 100 ||
    !email ||
    password.length < 8 ||
    password.length > 128 ||
    password !== confirmation
  )
    return null;

  return { fullName, email, password };
}

export function parseManagedUserInput(value: unknown) {
  if (!isRecord(value) || (value.role !== "CUSTOMER" && value.role !== "ADMIN"))
    return null;
  const registration = parseRegistrationInput(value);
  if (!registration) return null;
  if (value.role === "CUSTOMER") return { ...registration, role: "CUSTOMER" as const };

  const birthDate = typeof value.birthDate === "string" ? value.birthDate : "";
  const phone = typeof value.phone === "string" ? value.phone.trim().replace(/[\s.-]/g, "") : "";
  const address = typeof value.address === "string" ? value.address.trim() : "";
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(birthDate)
    ? new Date(`${birthDate}T00:00:00Z`)
    : null;
  if (
    !parsedDate ||
    Number.isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== birthDate ||
    birthDate < "1900-01-01" ||
    birthDate >= new Date().toISOString().slice(0, 10) ||
    !/^\+?\d{9,15}$/.test(phone) ||
    address.length < 5 ||
    address.length > 250
  ) return null;

  return { ...registration, role: "ADMIN" as const, birthDate, phone, address };
}

export function parseLoginInput(value: unknown) {
  if (!isRecord(value)) return null;
  const email = normalizeEmail(value.email);
  const password = typeof value.password === "string" ? value.password : "";
  return email && password.length >= 8 && password.length <= 128 ? { email, password } : null;
}

export function parseGoogleIdentityInput(value: unknown) {
  if (!isRecord(value)) return null;
  const email = normalizeEmail(value.email);
  if (!email) return null;
  const rawName = typeof value.fullName === "string" ? value.fullName.trim() : "";
  const fallback = email.split("@")[0].replace(/[._-]+/g, " ").trim();
  const fullName = rawName || (fallback.length >= 2 ? fallback.slice(0, 100) : `${fallback || "Khách"} Google`);
  if (fullName.length < 2 || fullName.length > 100) return null;
  return { email, fullName };
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string) {
  try {
    const [algorithm, n, r, p, saltText, keyText] = encoded.split("$");
    if (algorithm !== "scrypt") return false;
    if (Number(n) !== SCRYPT_N || Number(r) !== SCRYPT_R || Number(p) !== SCRYPT_P)
      return false;
    const salt = Buffer.from(saltText, "base64url");
    const expected = Buffer.from(keyText, "base64url");
    if (!salt.length || expected.length !== 64) return false;
    const actual = await deriveKey(password, salt, expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function normalizeEmail(value: unknown) {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deriveKey(password: string, salt: Buffer, length: number, options: ScryptOptions) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(password, salt, length, options, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}
