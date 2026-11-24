import test from 'node:test';
import assert from 'node:assert/strict';
import { isVnpayDemo } from '../../lib/vnpay-demo.ts';

test('VNPay demo requires explicit opt-in and an isolated local test database with fixed fake credentials', () => {
  const env={VNPAY_DEMO:'1',DATABASE_URL:'mysql://demo:demo@localhost/forme_test',VNPAY_TMN_CODE:'TEST1234',VNPAY_HASH_SECRET:'test-only-secret'};
  assert.equal(isVnpayDemo(env),true);
  assert.equal(isVnpayDemo({...env,VNPAY_DEMO:undefined}),false);
  assert.equal(isVnpayDemo({...env,DATABASE_URL:'mysql://demo:demo@localhost/forme'}),false);
  assert.equal(isVnpayDemo({...env,DATABASE_URL:'mysql://demo:demo@remote.example/forme_test'}),false);
  assert.equal(isVnpayDemo({...env,VNPAY_HASH_SECRET:'real-secret'}),false);
});
