import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoLocalQrPayload, createDemoQrDataUrl } from '../../lib/vnpay-demo-qr.ts';

test('localhost demo QR payload carries only local reference and amount without bank URLs or PII', async () => {
  const payload = createDemoLocalQrPayload({
    orderId: 'order-abc-123',
    txnRef: 'abcdef1234567890',
    amount: 279000,
  });
  assert.match(payload, /^FORME-DEMO\|ORDER:ORDER-ABC-123\|CODE:ABCDEF123456\|AMOUNT:279000\|VND\|NO-REAL-TRANSFER$/);
  assert.doesNotMatch(payload, /https?:\/\/|@|bank|stk|vietqr/i);
  const dataUrl = await createDemoQrDataUrl(payload);
  assert.match(dataUrl, /^data:image\/svg\+xml;base64,/);
  const svg = Buffer.from(dataUrl.split(',')[1], 'base64').toString('utf8');
  assert.match(svg, /<svg/);
  assert.doesNotMatch(svg, /customer|email|phone|txnRef/i);
  for (const bad of [
    { orderId: '', txnRef: 'abc123', amount: 1000 },
    { orderId: 'order-1', txnRef: 'bad ref!', amount: 1000 },
    { orderId: 'order-1', txnRef: 'abc123', amount: 0 },
    { orderId: 'order-1', txnRef: 'abc123', amount: -500 },
    { orderId: 'order-1', txnRef: 'abc123', amount: 12.5 },
  ]) {
    assert.throws(() => createDemoLocalQrPayload(bad));
  }
});
