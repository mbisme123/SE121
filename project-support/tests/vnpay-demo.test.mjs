import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoScanToken, getDemoPublicOrigin, isDemoLanOrigin, isVnpayDemo, selectDemoLanAddress, verifyDemoScanToken } from '../../lib/vnpay-demo.ts';

test('VNPay demo requires explicit opt-in and an isolated local test database with fixed fake credentials', () => {
  const env={VNPAY_DEMO:'1',DATABASE_URL:'mysql://demo:demo@localhost/forme_test',VNPAY_TMN_CODE:'TEST1234',VNPAY_HASH_SECRET:'test-only-secret',VNPAY_DEMO_SCAN_SECRET:'a'.repeat(43)};
  assert.equal(isVnpayDemo(env),true);
  assert.equal(isVnpayDemo({...env,VNPAY_DEMO:undefined}),false);
  assert.equal(isVnpayDemo({...env,DATABASE_URL:'mysql://demo:demo@localhost/forme'}),false);
  assert.equal(isVnpayDemo({...env,DATABASE_URL:'mysql://demo:demo@remote.example/forme_test'}),false);
  assert.equal(isVnpayDemo({...env,VNPAY_HASH_SECRET:'real-secret'}),false);
  assert.equal(isVnpayDemo({...env,VNPAY_DEMO_SCAN_SECRET:undefined}),false);
});

test('demo scan token is short-lived, scoped and tamper evident', () => {
  const token=createDemoScanToken({txnRef:'demo123',expiresAt:1_700_000_600_000,now:1_700_000_000_000,secret:'demo-secret'});
  assert.deepEqual(verifyDemoScanToken(token,{now:1_700_000_500_000,secret:'demo-secret'}),{txnRef:'demo123',expiresAt:1_700_000_600_000});
  assert.equal(verifyDemoScanToken(token,{now:1_700_000_600_001,secret:'demo-secret'}),null);
  assert.equal(verifyDemoScanToken(token,{now:1_700_000_600_000,secret:'demo-secret'}),null);
  assert.equal(verifyDemoScanToken(token.slice(0,-1)+'x',{now:1_700_000_500_000,secret:'demo-secret'}),null);
  assert.throws(()=>createDemoScanToken({txnRef:'demo123',expiresAt:1_700_000_900_001,now:1_700_000_000_000,secret:'demo-secret'}));
});

test('demo LAN selection validates an explicit adapter override and lists private candidates', () => {
  const addresses=['172.20.0.1','192.168.1.20','8.8.8.8'];
  assert.equal(selectDemoLanAddress(addresses),'172.20.0.1');
  assert.equal(selectDemoLanAddress(addresses,'192.168.1.20'),'192.168.1.20');
  assert.throws(()=>selectDemoLanAddress(addresses,'192.168.1.99'));
  assert.throws(()=>selectDemoLanAddress(addresses,'8.8.8.8'));
  assert.equal(isDemoLanOrigin('http://192.168.1.20:3100'),true);
  assert.equal(isDemoLanOrigin('http://8.8.8.8:3100'),false);
  assert.equal(isDemoLanOrigin('http://user:pass@192.168.1.20:3100'),false);
});

test('demo public origin accepts only a private LAN IPv4 with the fixed demo port', () => {
  assert.equal(getDemoPublicOrigin('192.168.1.20'),'http://192.168.1.20:3100');
  assert.equal(getDemoPublicOrigin('10.0.0.8'),'http://10.0.0.8:3100');
  assert.equal(getDemoPublicOrigin('172.16.0.9'),'http://172.16.0.9:3100');
  assert.equal(getDemoPublicOrigin('127.0.0.1'),null);
  assert.equal(getDemoPublicOrigin('8.8.8.8'),null);
});
