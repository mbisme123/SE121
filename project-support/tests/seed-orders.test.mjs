import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL is required');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {getPool}=await import('../../lib/database.ts');
const {createSalesReportService,parseSalesFilters}=await import('../../lib/sales-reports.ts');
const db=getPool();
async function cleanup(){
 for(const table of ['order_lifecycle','order_items'])await db.execute('DELETE FROM '+table+" WHERE order_id IN (SELECT id FROM orders WHERE user_id LIKE 'tasksix-seed-%')");
 await db.execute("DELETE FROM orders WHERE user_id LIKE 'tasksix-seed-%'");
 await db.execute("DELETE FROM users WHERE id LIKE 'tasksix-seed-%'");
 await db.execute("DELETE FROM inventory WHERE id='tasksix-seed-shirt'");
}
await cleanup();
after(async()=>{await cleanup();await db.end();});
const run=(env={})=>spawnSync(process.execPath,['--experimental-strip-types','scripts/seed-orders.mjs'],{env:{...process.env,DATABASE_URL:process.env.TEST_DATABASE_URL,NODE_ENV:'test',...env},encoding:'utf8',timeout:15000,windowsHide:true});
async function snapshot(){
 const rows=[];
 for(const query of ["SELECT * FROM users WHERE id LIKE 'tasksix-seed-%' ORDER BY id","SELECT * FROM inventory WHERE id='tasksix-seed-shirt'","SELECT * FROM inventory_colors WHERE inventory_id='tasksix-seed-shirt' ORDER BY id","SELECT * FROM inventory_color_sizes WHERE color_id='tasksix-seed-black' ORDER BY size","SELECT * FROM orders WHERE user_id LIKE 'tasksix-seed-%' ORDER BY id","SELECT * FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id LIKE 'tasksix-seed-%') ORDER BY order_id,product_id,color,size,product_name,unit_price,quantity","SELECT * FROM order_lifecycle WHERE order_id IN (SELECT id FROM orders WHERE user_id LIKE 'tasksix-seed-%') ORDER BY order_id"]){rows.push((await db.query(query))[0]);}
 return rows;
}
async function report(){
 const {salesReportReader}=await import('../../lib/sales-report-repository.ts');
 const service=createSalesReportService({async read(from,to){
 const snapshot=await salesReportReader.read(from,to);
 const orders=snapshot.orders.filter(o=>o.id.startsWith('demo-order-v1-')||o.id==='tasksix-seed-existing');
 const ids=new Set(orders.map(o=>o.id));
 return {orders,items:snapshot.items.filter(i=>ids.has(i.orderId))};
}});
return service.report(parseSalesFilters(new URLSearchParams('from=1970-01-01&to=2100-01-01')),true);
}

test('order seed preserves accounts, stock, existing orders/lifecycle and reports on rerun',async()=>{
 await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES ('tasksix-seed-buyer','Khách mẫu','forme.demo.tasksix@gmail.com','original-hash','CUSTOMER',0)");
 await db.execute("INSERT INTO inventory (id,name,category,quantity,price,fabric,care,search_text) VALUES ('tasksix-seed-shirt','Áo mẫu','Áo thun',10,101,'Cotton','Giặt nhẹ','ao mau')");
 await db.execute("INSERT INTO inventory_colors (id,inventory_id,name,hex,image,quantity,warning_quantity) VALUES ('tasksix-seed-black','tasksix-seed-shirt','Đen','#000000',?,10,2)",[Buffer.from([1,2,3])]);
 await db.execute("INSERT INTO inventory_color_sizes VALUES ('tasksix-seed-black','M',10,2)");
 await db.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES ('tasksix-seed-existing','tasksix-seed-buyer','existing',?,'Tên giữ nguyên','0901234567','Địa chỉ giữ nguyên','CASH','PENDING',101,30000,30101,0)",['original-hash'.padEnd(64,'0')]);
 await db.execute("INSERT INTO order_items VALUES ('tasksix-seed-existing','tasksix-seed-shirt','Áo cũ','Đen','M',1,101)");
 await db.execute("INSERT INTO order_lifecycle (order_id,status,updated_at,updated_by,cancellation_note) VALUES ('tasksix-seed-existing','CANCELLED',0,'tasksix-seed-buyer','Giữ nguyên')");
 const original=await snapshot();
 const first=run(); assert.equal(first.status,0,first.stderr);
 assert.equal(JSON.parse(first.stdout).added,30);
 const before=await snapshot(),totals=(await report()).totals;
 assert.deepEqual(before.slice(0,4),original.slice(0,4));
 assert.deepEqual(before[4].find(o=>o.id==='tasksix-seed-existing'),original[4][0]);
 assert.deepEqual(before[6],original[6]);
 assert.equal(before[4].length,31);
 const second=run(); assert.equal(second.status,0,second.stderr); assert.equal(JSON.parse(second.stdout).added,0);
 assert.deepEqual(await snapshot(),before);
 assert.deepEqual((await report()).totals,totals);
 const [bad]=await db.query("SELECT o.id FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.user_id='tasksix-seed-buyer' GROUP BY o.id,o.subtotal,o.shipping,o.total HAVING SUM(i.quantity*i.unit_price) != o.subtotal OR o.subtotal+o.shipping != o.total");
 assert.deepEqual(bad,[]);
});

test('seed rolls back earlier orders when a later idempotency key conflicts and closes its pool',async()=>{
 const email='forme.demo.tasksix.rollback@gmail.com';
 await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES ('tasksix-seed-rollback','Khách rollback',?,'original-hash','CUSTOMER',0)",[email]);
 const key='demo-order-v1-'+createHash('sha256').update(email).digest('hex').slice(0,12)+'-02';
 await db.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES ('tasksix-seed-blocker','tasksix-seed-rollback',?,?,'Tên giữ nguyên','0901234567','Địa chỉ giữ nguyên','CASH','PENDING',101,0,101,0)",[key,'x'.repeat(64)]);
 const before=await snapshot();
 const failed=run(); assert.notEqual(failed.status,0); assert.equal(failed.error,undefined,'failed seed must exit without an open pool');
 assert.deepEqual(await snapshot(),before);
});

test('seed refuses production before creating data or opening a lasting pool',async()=>{
 const before=await snapshot();
 const denied=run({NODE_ENV:'production'});
 assert.notEqual(denied.status,0); assert.equal(denied.error,undefined);
 assert.deepEqual(await snapshot(),before);
});

test('seed refuses a database outside the development and test naming boundary',()=>{
 const unsafe=new URL(process.env.TEST_DATABASE_URL);
 unsafe.pathname='/forme';
 const denied=run({DATABASE_URL:unsafe.toString()});
 assert.notEqual(denied.status,0); assert.equal(denied.error,undefined);
 assert.match(denied.stderr,/database name must end in _dev or _test/);
});
