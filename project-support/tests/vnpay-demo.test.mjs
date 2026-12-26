import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoPaymentRedirect, isVnpayDemo } from '../../lib/vnpay-demo.ts';
import {
  createDemoExpirySweeper,
  createDemoPaymentDecisionService,
  createDemoPaymentService,
  parseDemoPaymentAction,
} from '../../lib/vnpay-demo-payment.ts';

test('VNPay demo requires explicit opt-in and an isolated local test database', () => {
  const env = { VNPAY_DEMO: '1', DATABASE_URL: 'mysql://demo:demo@localhost/forme_test' };
  assert.equal(isVnpayDemo(env), true);
  assert.equal(isVnpayDemo({ ...env, VNPAY_DEMO: undefined }), false);
  assert.equal(isVnpayDemo({ ...env, DATABASE_URL: 'mysql://demo:demo@localhost/forme' }), false);
  assert.equal(isVnpayDemo({ ...env, DATABASE_URL: 'mysql://demo:demo@remote.example/forme_test' }), false);
  assert.equal(isVnpayDemo({ ...env, DATABASE_URL: 'postgres://demo:demo@localhost/forme_test' }), false);
  assert.equal(isVnpayDemo({ ...env, DATABASE_URL: 'mysql://demo:demo@[::1]/forme_test' }), true);
});

test('VNPay demo dev mode is limited to next dev on a local _dev database', () => {
  const env = { VNPAY_DEMO: 'dev', NODE_ENV: 'development', DATABASE_URL: 'mysql://demo:demo@localhost/forme_dev' };
  assert.equal(isVnpayDemo(env), true);
  assert.equal(isVnpayDemo({ ...env, NODE_ENV: 'production' }), false);
  assert.equal(isVnpayDemo({ ...env, NODE_ENV: undefined }), false);
  assert.equal(isVnpayDemo({ ...env, VNPAY_DEMO: '1' }), false);
  assert.equal(isVnpayDemo({ ...env, DATABASE_URL: 'mysql://demo:demo@localhost/forme' }), false);
  assert.equal(isVnpayDemo({ ...env, DATABASE_URL: 'mysql://demo:demo@remote.example/forme_dev' }), false);
});

test('checkout redirect remains local with a 300-second server window', () => {
  const payment = createDemoPaymentRedirect({ amount: 279000, now: 1000 });
  assert.match(payment.txnRef, /^[a-f0-9]{32}$/);
  assert.equal(payment.paymentUrl, '/payment/vnpay/demo?txnRef=' + payment.txnRef);
  assert.equal(payment.expiresAt, 301_000);
});

test('demo action parser supports confirm/cancel/expire and legacy outcome mapping', () => {
  assert.equal(parseDemoPaymentAction({ action: 'confirm' }), 'confirm');
  assert.equal(parseDemoPaymentAction({ action: 'cancel' }), 'cancel');
  assert.equal(parseDemoPaymentAction({ action: 'expire' }), 'expire');
  assert.equal(parseDemoPaymentAction({ outcome: 'success' }), 'confirm');
  assert.equal(parseDemoPaymentAction({ outcome: 'failure' }), 'cancel');
  assert.equal(parseDemoPaymentAction({ action: 'invalid' }), null);
  assert.equal(parseDemoPaymentAction({ outcome: 'other' }), null);
  assert.equal(parseDemoPaymentAction(null), null);
});

test('demo confirmation and decision service return local return URLs by verified outcome', async () => {
  const input = { txnRef: 'demo123', outcome: 'failure', ownerId: 'buyer' };
  const complete = createDemoPaymentService(async (command, clock) => {
    assert.deepEqual(command, input);
    assert.equal(clock(), 1000);
    return 'completed';
  }, () => 1000);
  assert.deepEqual(await complete(input), {
    kind: 'completed',
    returnUrl: '/payment/vnpay/return?txnRef=demo123&result=failure',
  });
  const conflict = createDemoPaymentService(async () => 'conflict');
  assert.deepEqual(await conflict(input), { kind: 'conflict' });

  const decisions = createDemoPaymentDecisionService(async (command, clock) => {
    const base = {
      txnRef: command.txnRef,
      orderId: 'order-1',
      amount: 100000,
      paymentMethod: 'VNPAY',
      expiresAt: 301_000,
      paidAt: command.action === 'confirm' ? clock() : null,
      serverTime: clock(),
    };
    if (command.action === 'confirm') {
      return { kind: 'completed', changed: true, status: { ...base, paymentStatus: 'PAID', orderStatus: 'PENDING', failureReason: null } };
    }
    if (command.action === 'cancel') {
      return { kind: 'completed', changed: true, status: { ...base, paymentStatus: 'EXPIRED', orderStatus: 'CANCELLED', failureReason: 'cancelled' } };
    }
    return { kind: 'not_expired', changed: false, status: { ...base, paymentStatus: 'PENDING', orderStatus: 'PENDING', failureReason: null } };
  }, () => 2000);

  const paid = await decisions.confirm('demo123', 'buyer');
  assert.equal(paid.kind, 'completed');
  assert.equal(paid.returnUrl, '/payment/vnpay/return?txnRef=demo123');

  const cancelled = await decisions.cancel('demo123', 'buyer');
  assert.equal(cancelled.kind, 'completed');
  assert.equal(cancelled.returnUrl, '/payment/vnpay/return?txnRef=demo123&result=cancelled');

  const notExpired = await decisions.expire('demo123', 'buyer');
  assert.equal(notExpired.kind, 'not_expired');
});

test('local expiry sweeper requires demo _test env, runs bounded batches, and isolates per-order errors', async () => {
  const demoEnv = { VNPAY_DEMO: '1', DATABASE_URL: 'mysql://demo:demo@127.0.0.1/forme_test' };
  let queryCalls = 0;
  const expiredRefs = [];
  const sweeper = createDemoExpirySweeper(
    {
      async dueDemoRefs(_now, limit, exclude = []) {
        queryCalls += 1;
        const all = ['ref1', 'ref2', 'ref3', 'ref4'].filter(ref => !exclude.includes(ref) && !expiredRefs.includes(ref));
        return all.slice(0, limit);
      },
      async resolve(command, clock) {
        if (command.txnRef === 'ref2') throw new Error('Simulated DB failure');
        expiredRefs.push(command.txnRef);
        return {
          kind: 'completed',
          changed: true,
          status: {
            txnRef: command.txnRef,
            orderId: `order-${command.txnRef}`,
            amount: 100000,
            paymentMethod: 'VNPAY',
            paymentStatus: 'EXPIRED',
            orderStatus: 'CANCELLED',
            expiresAt: 1000,
            paidAt: null,
            serverTime: clock(),
            failureReason: 'expired',
          },
        };
      },
    },
    () => 5000,
  );

  // Blocked when demo flag or _test database requirement is not met
  const blocked = await sweeper({ env: { ...demoEnv, VNPAY_DEMO: '0' }, batchSize: 2, maxBatches: 3 });
  assert.deepEqual(blocked, { processed: 0, expired: 0, skipped: 0, failed: 0, failedRefs: [] });
  assert.equal(queryCalls, 0);

  // Processes batches, isolates ref2 error, continues to ref3 and ref4
  const summary = await sweeper({ env: demoEnv, batchSize: 2, maxBatches: 3 });
  assert.deepEqual(summary, { processed: 4, expired: 3, skipped: 0, failed: 1, failedRefs: ['ref2'] });
  assert.deepEqual(expiredRefs, ['ref1', 'ref3', 'ref4']);
});
