import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { formatVnpayDate, buildVnpayPaymentUrl, verifyVnpayCallback, loadVnpayConfig } from '../../lib/vnpay.ts';

const config = { tmnCode: 'TEST1234', hashSecret: 'test-only-secret', paymentUrl: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html', returnUrl: 'https://example.test/payment/vnpay/return', queryUrl: 'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction', serverIp: '127.0.0.1', trustProxy: false };
const createdAt = Date.parse('2026-11-22T05:34:56Z');
const input = { txnRef: '20261122abcdef', amount: 610000, orderInfo: 'Thanh toán áo', clientIp: '127.0.0.1', createdAt, expiresAt: createdAt + 900000 };
const canonical = params => [...params].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k, v]) => `${encodeURIComponent(k).replace(/%20/g, '+')}=${encodeURIComponent(v).replace(/%20/g, '+')}`).join('&');
const signed = entries => { const params = new URLSearchParams(entries); params.set('vnp_SecureHash', createHmac('sha512', config.hashSecret).update(canonical(params)).digest('hex')); return params; };

test('VNPay dates and PAY URL follow GMT+7 and the signed canonical query', () => {
  assert.equal(formatVnpayDate(createdAt), '20261122123456');
  const url = new URL(buildVnpayPaymentUrl(config, input));
  assert.equal(url.origin, 'https://sandbox.vnpayment.vn');
  const hash = url.searchParams.get('vnp_SecureHash'); url.searchParams.delete('vnp_SecureHash');
  assert.equal(hash, createHmac('sha512', config.hashSecret).update(canonical(url.searchParams)).digest('hex'));
  assert.equal(url.searchParams.get('vnp_Amount'), '61000000');
  assert.equal(url.searchParams.get('vnp_ExpireDate'), '20261122124956');
  assert.equal(url.searchParams.get('vnp_Version'), '2.1.0');
  assert.equal(url.searchParams.get('vnp_Command'), 'pay');
  assert.equal(url.searchParams.get('vnp_CurrCode'), 'VND');
});

test('amount is validated before signing', () => {
  for (const amount of [4999, -1, 1.5, Number.MAX_SAFE_INTEGER]) assert.throws(() => buildVnpayPaymentUrl(config, { ...input, amount }));
});

test('callback requires a valid signature, unique fields, matching merchant and integral amount', () => {
  const entries = { vnp_TmnCode: config.tmnCode, vnp_TxnRef: input.txnRef, vnp_Amount: '61000000', vnp_ResponseCode: '00', vnp_TransactionStatus: '00', vnp_TransactionNo: '12345' };
  assert.ok(verifyVnpayCallback(config, signed(entries)));
  const invalid = signed(entries); invalid.set('vnp_SecureHash', '0'.repeat(128));
  assert.throws(() => verifyVnpayCallback(config, invalid));
  const duplicate = signed(entries); duplicate.append('vnp_Amount', '61000000');
  assert.throws(() => verifyVnpayCallback(config, duplicate));
  assert.throws(() => verifyVnpayCallback(config, signed({ ...entries, vnp_TmnCode: 'OTHER' })));
  assert.throws(() => verifyVnpayCallback(config, signed({ ...entries, vnp_Amount: '1.5' })));
});

test('configuration is absent when unset and rejects partial or non-sandbox configuration', () => {
  assert.equal(loadVnpayConfig({}), null);
  assert.throws(() => loadVnpayConfig({ VNPAY_TMN_CODE: 'TEST' }));
});

 test('QueryDR request and response use the documented pipe-delimited HMAC', async () => {
  const { buildVnpayQueryRequest, verifyVnpayQueryResponse } = await import('../../lib/vnpay.ts');
  const request = buildVnpayQueryRequest(config, { requestId: 'req123', txnRef: input.txnRef, transactionDate: createdAt, createdAt, serverIp: '127.0.0.1' });
  const data = ['req123','2.1.0','querydr',config.tmnCode,input.txnRef,'20261122123456','20261122123456','127.0.0.1',request.vnp_OrderInfo].join('|');
  assert.equal(request.vnp_SecureHash, createHmac('sha512', config.hashSecret).update(data).digest('hex'));
  const result = { vnp_ResponseId:'abc', vnp_Command:'querydr', vnp_ResponseCode:'00', vnp_Message:'Success', vnp_TmnCode:config.tmnCode, vnp_TxnRef:input.txnRef, vnp_Amount:'61000000', vnp_BankCode:'NCB', vnp_PayDate:'20261122123500', vnp_TransactionNo:'123', vnp_TransactionType:'01', vnp_TransactionStatus:'00', vnp_OrderInfo:'Query', vnp_PromotionCode:'', vnp_PromotionAmount:'' };
  result.vnp_SecureHash = createHmac('sha512', config.hashSecret).update(Object.values(result).join('|')).digest('hex');
  assert.ok(verifyVnpayQueryResponse(config, result));
  result.vnp_TransactionStatus = '02';
  assert.throws(() => verifyVnpayQueryResponse(config, result));
});

test('configuration permits only sandbox PAY and a valid server IP', () => {
  const env = { VNPAY_TMN_CODE:'TEST1234', VNPAY_HASH_SECRET:'test-only-secret', VNPAY_PAYMENT_URL:config.paymentUrl, VNPAY_RETURN_URL:config.returnUrl, VNPAY_SERVER_IP:'127.0.0.1' };
  assert.equal(loadVnpayConfig(env).serverIp, '127.0.0.1');
  assert.throws(() => loadVnpayConfig({ ...env, VNPAY_SERVER_IP:'not-an-ip' }));
  assert.throws(() => loadVnpayConfig({ ...env, VNPAY_PAYMENT_URL:'https://pay.vnpay.vn/paymentv2/vpcpay.html' }));
  assert.throws(() => loadVnpayConfig({ ...env, VNPAY_RETURN_URL:'http://example.test/return' }));
});

test('forwarded client IP is only accepted from a configured trusted proxy', async () => {
  const { getVnpayClientIp } = await import('../../lib/vnpay.ts');
  assert.equal(getVnpayClientIp(new Headers({ 'x-forwarded-for':'203.0.113.5' }), false), '127.0.0.1');
  assert.equal(getVnpayClientIp(new Headers({ 'x-forwarded-for':'203.0.113.5' }), true), '203.0.113.5');
  assert.equal(getVnpayClientIp(new Headers({ 'x-forwarded-for':'203.0.113.5, 198.51.100.9' }), true), '127.0.0.1');
});

test('duplicate hashes and unknown callback fields are rejected', () => {
  const params = signed({ vnp_TmnCode: config.tmnCode, vnp_TxnRef: input.txnRef, vnp_Amount:'61000000', vnp_ResponseCode:'00', vnp_TransactionStatus:'00' });
  const duplicate = new URLSearchParams(); duplicate.append('vnp_SecureHash', ''); for (const [key, value] of params) duplicate.append(key, value);
  assert.throws(() => verifyVnpayCallback(config, duplicate));
  const unknown = signed({ vnp_TmnCode: config.tmnCode, vnp_TxnRef: input.txnRef, vnp_Amount:'61000000', vnp_ResponseCode:'00', vnp_TransactionStatus:'00', vnp_Unknown:'x' });
  assert.throws(() => verifyVnpayCallback(config, unknown));
});

test('successful callback must identify a numeric VNPay transaction', () => {
  const entries = { vnp_TmnCode: config.tmnCode, vnp_TxnRef: input.txnRef, vnp_Amount: '61000000', vnp_ResponseCode: '00', vnp_TransactionStatus: '00' };
  for (const transactionNo of [undefined, '', 'abc', '1234567890123456']) {
    const callback = { ...entries };
    if (transactionNo !== undefined) callback.vnp_TransactionNo = transactionNo;
    assert.throws(() => verifyVnpayCallback(config, signed(callback)));
  }
  assert.equal(verifyVnpayCallback(config, signed({ ...entries, vnp_TransactionNo: '12345' })).transactionNo, '12345');
});
