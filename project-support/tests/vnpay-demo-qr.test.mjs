import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoQrDataUrl, createDemoScanUrl } from '../../lib/vnpay-demo-qr.ts';

test('demo QR encodes only a private LAN scan URL and an opaque token', async () => {
  const url=createDemoScanUrl({origin:'http://192.168.1.20:3100',token:'opaque_token-123'});
  assert.equal(url,'http://192.168.1.20:3100/payment/vnpay/demo/scan?token=opaque_token-123');
  const dataUrl=await createDemoQrDataUrl(url);
  assert.match(dataUrl,/^data:image\/svg\+xml;base64,/);
  const svg=Buffer.from(dataUrl.split(',')[1],'base64').toString('utf8');
  assert.match(svg,/<svg/);
  assert.doesNotMatch(svg,/customer|email|phone|txnRef/i);
});

test('demo QR refuses public, localhost, credentialed and malformed origins', () => {
  for (const origin of ['http://localhost:3100','http://8.8.8.8:3100','https://user:pass@192.168.1.20:3100','http://192.168.1.20:3000','not-a-url']) {
    assert.throws(()=>createDemoScanUrl({origin,token:'opaque_token-123'}));
  }
});
