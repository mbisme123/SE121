import test, {after} from 'node:test';
import assert from 'node:assert/strict';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL required');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {getPool}=await import('../../lib/database.ts');
const db=getPool();
const prefix='ops-review-fixture-';
async function clean(){await db.execute("DELETE e FROM payment_review_resolution_events e JOIN payment_attempts p ON p.id=e.attempt_id WHERE p.id LIKE ?",[prefix+'%']);await db.execute('DELETE FROM payment_attempts WHERE id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM order_lifecycle WHERE order_id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM order_items WHERE order_id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM orders WHERE id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM users WHERE id=?',[prefix+'user']);}
await clean();
after(async()=>{await clean();await db.end();});
await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES (?, 'Test User','ops-review-fixture@gmail.com','test','CUSTOMER',0)",[prefix+'user']);
for (let i=0;i<3;i++) {
 const id=prefix+i;
 await db.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES (?,?,?,?,'Test User','0900000000','test address','VNPAY','REVIEW_REQUIRED',5000,0,5000,1)",[id,prefix+'user',id,'0'.repeat(64)]);
 await db.execute("INSERT INTO order_lifecycle (order_id,status,updated_at,updated_by) VALUES (?,'PENDING',1,?)",[id,prefix+'user']);
 await db.execute("INSERT INTO payment_attempts (id,order_id,provider,txn_ref,amount,status,payment_url,created_at,expires_at,updated_at,review_resolved_at,review_resolved_by,review_resolution_ref,review_resolution_kind) VALUES (?,?,'VNPAY',?,5000,'REVIEW_REQUIRED','https://secret.invalid',1,2,?,?,?,?,?)",[id,id,`opsref${i}`,1000+i,i===2?2000:null,i===2?'admin-id':null,i===2?'case1':null,i===2?'NO_CHARGE_CONFIRMED':null]);
}
test('payment review read model filters, orders and never returns signed URLs',async()=>{
 const {listPaymentReviews,getPaymentReview}=await import('../../lib/payment-review-repository.ts');
 const open=await listPaymentReviews({page:1,state:'OPEN',from:1000,toExclusive:1003});
 assert.equal(open.total,2);assert.deepEqual(open.reviews.map(x=>x.txnRef),['opsref1','opsref0']);
 const resolved=await listPaymentReviews({page:1,state:'RESOLVED',resolution:'NO_CHARGE_CONFIRMED',from:1000,toExclusive:1003});
 assert.equal(resolved.total,1);assert.equal(resolved.reviews[0].txnRef,'opsref2');
 const detail=await getPaymentReview('opsref0');assert.equal(detail.orderId,prefix+'0');
 assert.equal(JSON.stringify(detail).includes('secret.invalid'),false);
 assert.equal(await getPaymentReview('missingref'),null);
});
