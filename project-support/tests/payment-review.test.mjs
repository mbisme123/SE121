import test, {after} from 'node:test';
import assert from 'node:assert/strict';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL required');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {getPool}=await import('../../lib/database.ts');
const db=getPool();
const prefix='ops-review-fixture-';
async function clean(){await db.execute("DELETE e FROM payment_review_resolution_events e JOIN payment_attempts p ON p.id=e.attempt_id WHERE p.id LIKE ?",[prefix+'%']);await db.execute('DELETE FROM payment_attempts WHERE id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM order_lifecycle WHERE order_id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM order_items WHERE order_id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM orders WHERE id LIKE ?',[prefix+'%']);await db.execute('DELETE FROM users WHERE id IN (?,?)',[prefix+'user',prefix+'admin']);}
await clean();
after(async()=>{await clean();await db.end();});
await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES (?, 'Test User','ops-review-fixture@gmail.com','test','CUSTOMER',0)",[prefix+'user']);
await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES (?, 'Test Admin','ops-review-admin@gmail.com','test','ADMIN',0)",[prefix+'admin']);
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

test('payment review read API checks role and rejects invalid queries before returning private data',async()=>{
 const {reviewListGET,reviewDetailGET,reconcileRunsGET}=await import('../../lib/payment-review-api.ts');
 const {createSession}=await import('../../lib/auth-repository.ts');
 const admin=`forme_session=${await createSession(prefix+'admin')}`, customer=`forme_session=${await createSession(prefix+'user')}`;
 const request=(path,cookie='')=>new Request(`http://local.test${path}`,{headers:{Cookie:cookie}});
 assert.equal((await reviewListGET(request('/api/admin/payments/reviews?bad=1'))).status,401);
 assert.equal((await reviewListGET(request('/api/admin/payments/reviews?bad=1',customer))).status,403);
 for(const query of ['?bad=1','?page=1&page=2','?state=OPEN&resolution=NO_CHARGE_CONFIRMED','?state=INVALID'])
   assert.equal((await reviewListGET(request('/api/admin/payments/reviews'+query,admin))).status,422);
 const list=await reviewListGET(request('/api/admin/payments/reviews?state=OPEN',admin));
 assert.equal(list.status,200);assert.match(list.headers.get('cache-control'),/no-store/);
 const detail=await reviewDetailGET(request('/api/admin/payments/reviews/opsref0',admin),{params:Promise.resolve({txnRef:'opsref0'})});
 assert.equal(detail.status,200);assert.equal(JSON.stringify(await detail.json()).includes('secret.invalid'),false);
 assert.equal((await reviewDetailGET(request('/api/admin/payments/reviews/nope',admin),{params:Promise.resolve({txnRef:'nope'})})).status,404);
 assert.equal((await reconcileRunsGET(request('/api/admin/payments/reconcile-runs?limit=51',admin))).status,422);
});

test('payment review adapters authorize origin, bind admin actor and enforce idempotency',async()=>{
 const {reviewResolvePOST}=await import('../../lib/payment-review-api.ts');
 const {createSession}=await import('../../lib/auth-repository.ts');
 const admin=`forme_session=${await createSession(prefix+'admin')}`,customer=`forme_session=${await createSession(prefix+'user')}`;
 const context={params:Promise.resolve({txnRef:'opsref0'})};
 const request=(cookie,origin,body)=>new Request('http://local.test/api/admin/payments/reviews/opsref0/resolve',{method:'POST',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 const body={resolution:'NO_CHARGE_CONFIRMED',reference:'CASE_123'};
 assert.equal((await reviewResolvePOST(request('','http://local.test',body),context)).status,401);
 assert.equal((await reviewResolvePOST(request(customer,'http://local.test',body),context)).status,403);
 assert.equal((await reviewResolvePOST(request(admin,'https://evil.test',body),context)).status,403);
 assert.equal((await reviewResolvePOST(request(admin,'http://local.test',{...body,actor:'spoof'}),context)).status,422);
 assert.equal((await reviewResolvePOST(request(admin,'http://local.test',{...body,reference:'not safe!'}),context)).status,422);
 assert.equal((await reviewResolvePOST(request(admin,'http://local.test',body),context)).status,200);
 const [stored]=await db.execute("SELECT review_resolved_by,review_resolution_kind FROM payment_attempts WHERE txn_ref='opsref0'");
 assert.equal(stored[0].review_resolved_by,prefix+'admin');assert.equal(stored[0].review_resolution_kind,body.resolution);
 assert.equal((await reviewResolvePOST(request(admin,'http://local.test',body),context)).status,200);
 assert.equal((await reviewResolvePOST(request(admin,'http://local.test',{...body,reference:'OTHER'}),context)).status,409);
});
