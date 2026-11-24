import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

export type VnpayConfig = { tmnCode: string; hashSecret: string; paymentUrl: string; returnUrl: string; queryUrl: string; serverIp: string; trustProxy: boolean };
type PayInput = { txnRef: string; amount: number; orderInfo: string; clientIp: string; createdAt: number; expiresAt: number };
type QueryInput = { requestId: string; txnRef: string; transactionDate: number; createdAt: number; serverIp: string };
const queryUrl = "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction";
const paymentUrl = "https://sandbox.vnpayment.vn/paymentv2/vpcpay.html";
const hash = (secret: string, value: string) => createHmac("sha512", secret).update(value, "utf8").digest("hex");
function equalHash(actual: string, expected: string) {
  if (!/^[a-fA-F0-9]{128}$/.test(actual)) return false;
  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(expected, "hex"));
}
function canonical(params: URLSearchParams) {
  return [...params].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => `${encodeURIComponent(key).replace(/%20/g, "+")}=${encodeURIComponent(value).replace(/%20/g, "+")}`).join("&");
}
export function loadVnpayConfig(env: NodeJS.ProcessEnv): VnpayConfig | null {
  const { VNPAY_TMN_CODE: tmnCode, VNPAY_HASH_SECRET: hashSecret, VNPAY_PAYMENT_URL: pay, VNPAY_RETURN_URL: ret, VNPAY_SERVER_IP: serverIp } = env;
  if (![tmnCode, hashSecret, pay, ret, serverIp].some(Boolean)) return null;
  if (!tmnCode || !hashSecret || !pay || !ret || !serverIp || !isIP(serverIp)) throw new Error("Invalid VNPay configuration");
  let returnUrl: URL;
  try { returnUrl = new URL(ret); } catch { throw new Error("Invalid VNPay configuration"); }
  if (pay !== paymentUrl || returnUrl.protocol !== "https:" || returnUrl.username || returnUrl.password) throw new Error("Invalid VNPay configuration");
  return { tmnCode, hashSecret, paymentUrl: pay, returnUrl: ret, queryUrl, serverIp, trustProxy: env.TRUST_PROXY === "1" };
}
export function formatVnpayDate(epochMs: number) {
  const date = new Date(epochMs + 7 * 60 * 60 * 1000);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid date");
  return date.toISOString().slice(0, 19).replace(/[-T:]/g, "");
}
export function buildVnpayPaymentUrl(config: VnpayConfig, input: PayInput) {
  if (!Number.isSafeInteger(input.amount) || input.amount < 5000 || !Number.isSafeInteger(input.amount * 100) || !isIP(input.clientIp) || !/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || input.expiresAt !== input.createdAt + 900000) throw new Error("Invalid payment input");
  const params = new URLSearchParams({ vnp_Version: "2.1.0", vnp_Command: "pay", vnp_TmnCode: config.tmnCode, vnp_Amount: String(input.amount * 100), vnp_CurrCode: "VND", vnp_TxnRef: input.txnRef, vnp_OrderInfo: input.orderInfo, vnp_OrderType: "other", vnp_Locale: "vn", vnp_ReturnUrl: config.returnUrl, vnp_IpAddr: input.clientIp, vnp_CreateDate: formatVnpayDate(input.createdAt), vnp_ExpireDate: formatVnpayDate(input.expiresAt) });
  const data = canonical(params);
  return `${config.paymentUrl}?${data}&vnp_SecureHash=${hash(config.hashSecret, data)}`;
}
const callbackKeys = new Set(["vnp_Amount", "vnp_BankCode", "vnp_BankTranNo", "vnp_CardType", "vnp_OrderInfo", "vnp_PayDate", "vnp_ResponseCode", "vnp_TmnCode", "vnp_TransactionNo", "vnp_TransactionStatus", "vnp_TxnRef", "vnp_SecureHash"]);
export function verifyVnpayCallback(config: VnpayConfig, searchParams: URLSearchParams) {
  const params = new URLSearchParams(); let count = 0; let signature = ""; let seenSignature = false;
  for (const [key, value] of searchParams) {
    if (++count > 20 || !callbackKeys.has(key) || value.length > 512 || params.has(key) || (key === "vnp_SecureHash" && seenSignature)) throw new Error("Invalid callback");
    if (key === "vnp_SecureHash") { signature = value; seenSignature = true; } else params.append(key, value);
  }
  if (!equalHash(signature, hash(config.hashSecret, canonical(params))) || params.get("vnp_TmnCode") !== config.tmnCode || !/^[A-Za-z0-9]{1,100}$/.test(params.get("vnp_TxnRef") ?? "") || !/^\d+$/.test(params.get("vnp_Amount") ?? "") || !Number.isSafeInteger(Number(params.get("vnp_Amount"))) || Number(params.get("vnp_Amount")) % 100 !== 0 || !/^\d{2}$/.test(params.get("vnp_ResponseCode") ?? "") || !/^\d{2}$/.test(params.get("vnp_TransactionStatus") ?? "")) throw new Error("Invalid callback");
  if (params.get("vnp_ResponseCode") === "00" && params.get("vnp_TransactionStatus") === "00" && !/^\d{1,15}$/.test(params.get("vnp_TransactionNo") ?? "")) throw new Error("Invalid callback");
  if ((params.get("vnp_BankCode")?.length ?? 0) > 32 || (params.get("vnp_CardType")?.length ?? 0) > 32 || (params.has("vnp_PayDate") && !/^\d{14}$/.test(params.get("vnp_PayDate") ?? ""))) throw new Error("Invalid callback");
  return { txnRef: params.get("vnp_TxnRef")!, amount: Number(params.get("vnp_Amount")) / 100, responseCode: params.get("vnp_ResponseCode")!, transactionStatus: params.get("vnp_TransactionStatus")!, transactionNo: params.get("vnp_TransactionNo"), bankCode: params.get("vnp_BankCode"), cardType: params.get("vnp_CardType"), payDate: params.get("vnp_PayDate") };
}
export function buildVnpayQueryRequest(config: VnpayConfig, input: QueryInput) {
  if (!/^[A-Za-z0-9]{1,32}$/.test(input.requestId) || !/^[A-Za-z0-9]{1,100}$/.test(input.txnRef) || !isIP(input.serverIp)) throw new Error("Invalid query input");
  const body = { vnp_RequestId: input.requestId, vnp_Version: "2.1.0", vnp_Command: "querydr", vnp_TmnCode: config.tmnCode, vnp_TxnRef: input.txnRef, vnp_TransactionDate: formatVnpayDate(input.transactionDate), vnp_CreateDate: formatVnpayDate(input.createdAt), vnp_IpAddr: input.serverIp, vnp_OrderInfo: "Query payment" };
  return { ...body, vnp_SecureHash: hash(config.hashSecret, Object.values(body).join("|")) };
}
const responseKeys = ["vnp_ResponseId", "vnp_Command", "vnp_ResponseCode", "vnp_Message", "vnp_TmnCode", "vnp_TxnRef", "vnp_Amount", "vnp_BankCode", "vnp_PayDate", "vnp_TransactionNo", "vnp_TransactionType", "vnp_TransactionStatus", "vnp_OrderInfo", "vnp_PromotionCode", "vnp_PromotionAmount"] as const;
export function verifyVnpayQueryResponse(config: VnpayConfig, body: Record<string, unknown>) {
  if (!body || typeof body !== "object" || typeof body.vnp_SecureHash !== "string" || responseKeys.some(k => body[k] != null && (typeof body[k] !== "string" || body[k].length > 512))) throw new Error("Invalid query response");
  const data = responseKeys.map(k => body[k] ?? "").join("|");
  if (!equalHash(body.vnp_SecureHash, hash(config.hashSecret, data)) || body.vnp_TmnCode !== config.tmnCode || body.vnp_Command !== "querydr" || !/^\d{2}$/.test(String(body.vnp_ResponseCode ?? ""))) throw new Error("Invalid query response");
  return { responseCode: String(body.vnp_ResponseCode), transactionStatus: typeof body.vnp_TransactionStatus === "string" ? body.vnp_TransactionStatus : null, txnRef: body.vnp_TxnRef, amount: body.vnp_Amount, transactionNo: body.vnp_TransactionNo };
}
export function getVnpayClientIp(headers: Headers, trustProxy: boolean) {
  const forwarded = trustProxy ? headers.get("x-forwarded-for") : null;
  if (!forwarded || forwarded.length > 512) return "127.0.0.1";
  const hops = forwarded.split(",").map(hop => hop.trim());
  return hops.length <= 10 && hops.every(hop => isIP(hop)) ? hops[0] : "127.0.0.1";
}
