import test, {after} from 'node:test';
import assert from 'node:assert/strict';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL required');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {getPool}=await import('../../lib/database.ts');
const db=getPool();
after(async()=>{await db.execute("DELETE FROM payment_reconcile_runs WHERE id LIKE 'ops-test-%'");await db.end();});
test('reconciliation run records success, counters and sanitized failure', async()=>{
 const {runPaymentReconciliation}=await import('../../lib/payment-operations.ts');
 const base={now:Date.now(),triggerSource:'CLI',limit:1,leaseMs:1000,gateway:{query:async()=>({kind:'REVIEW'})}};
 const success=await runPaymentReconciliation({...base,id:'ops-test-success',reconcile:async()=>({paid:1,expired:2,review:3,errors:4})});
 assert.deepEqual([success.status,success.paid,success.expired,success.review,success.errors],['SUCCEEDED',1,2,3,4]);
 await assert.rejects(runPaymentReconciliation({...base,id:'ops-test-failure',triggerSource:'HTTP',reconcile:async()=>{throw new Error('sensitive-test-detail');}}),/RECONCILE_FAILED/);
 const [rows]=await db.execute("SELECT status,trigger_source AS source,failure_code AS code FROM payment_reconcile_runs WHERE id='ops-test-failure'");
 assert.deepEqual(rows[0],{status:'FAILED',source:'HTTP',code:'RECONCILE_FAILED'});
 assert.equal(JSON.stringify(rows).includes('sensitive-test-detail'),false);
});
test('reconciliation run zero-work and overlapping runs keep separate audit records', async()=>{
 const {runPaymentReconciliation}=await import('../../lib/payment-operations.ts');
 const base={now:Date.now(),limit:1,leaseMs:1000,gateway:{query:async()=>({kind:'REVIEW'})},reconcile:async()=>({paid:0,expired:0,review:0,errors:0})};
 const results=await Promise.all([runPaymentReconciliation({...base,id:'ops-test-a',triggerSource:'CLI'}),runPaymentReconciliation({...base,id:'ops-test-b',triggerSource:'HTTP'})]);
 assert.deepEqual(results.map(x=>x.status),['SUCCEEDED','SUCCEEDED']);
 assert.equal(results[0].paid+results[0].expired+results[0].review+results[0].errors,0);
 const [rows]=await db.execute("SELECT COUNT(*) AS n FROM payment_reconcile_runs WHERE id IN ('ops-test-a','ops-test-b') AND status='SUCCEEDED'");
 assert.equal(Number(rows[0].n),2);
});
