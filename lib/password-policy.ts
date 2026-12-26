export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export function validateRegistration(password: string, confirmation: string) {
  return password === confirmation ? "" : "Mật khẩu xác nhận chưa trùng khớp.";
}
