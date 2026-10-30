import test, { after } from 'node:test';
import assert from 'node:assert/strict';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL is required');
process.env.DATABASE_URL=process.env.TEST_DATABASE_URL;
const {getPool}=await import('../../lib/database.ts');
const {createManagedUser,createSession,createUser}=await import('../../lib/auth-repository.ts');
const {stockAlertsGET}=await import('../../lib/stock-alert-api.ts');
const db=getPool();
async function cleanup(){
 await db.execute("DELETE FROM users WHERE email LIKE 'tasksix-stock-%'");
 await db.execute("DELETE FROM inventory WHERE id LIKE 'tasksix-stock-%'");
}
await cleanup();
after(async()=>{await cleanup();await db.end();});
const admin=await createManagedUser({fullName:'Admin kho',email:'tasksix-stock-admin@gmail.com',passwordHash:'secret',role:'ADMIN',birthDate:'1990-01-01',phone:'0901234567',address:'Địa chỉ riêng'});
const customer=await createUser({fullName:'Khách kho',email:'tasksix-stock-customer@gmail.com',passwordHash:'secret'});
const adminCookie='forme_session='+await createSession(admin.id), customerCookie='forme_session='+await createSession(customer.id);
const request=(query='',cookie=adminCookie)=>new Request('http://local.test/api/admin/reports/stock-alerts'+query,{headers:{Cookie:cookie}});
async function product(key,quantity,threshold){
 const id='tasksix-stock-'+key;
 await db.execute('INSERT INTO inventory (id,name,category,quantity,price,fabric,care,search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',[id,'Hàng '+id,'Áo thun',quantity,100000,'Cotton','Giặt nhẹ',id]);
 await db.execute('INSERT INTO inventory_colors (id,inventory_id,name,hex,image,quantity,warning_quantity) VALUES (?, ?, ?, ?, ?, ?, ?)',[id,id,'Đen','#000000',Buffer.from([1]),quantity,999]);
 await db.execute('INSERT INTO inventory_color_sizes VALUES (?, ?, ?, ?)',[id,'M',quantity,threshold]);
}
async function alerts(){
 const first=(await (await stockAlertsGET(request())).json()).data;
 const items=[...first.items];
 for(let page=2;page<=first.totalPages;page++)items.push(...(await (await stockAlertsGET(request('?page='+page))).json()).data.items);
 return {...first,items};
}

test('stock alert API checks admin before query and always uses private no-store',async()=>{
 assert.equal((await stockAlertsGET(request('?page=bad',''))).status,401);
 assert.equal((await stockAlertsGET(request('?page=bad',customerCookie))).status,403);
 for(const query of ['?page=0','?page=1&page=2','?from=2026-01-01','?page=1000001','?page=1.5']) assert.equal((await stockAlertsGET(request(query))).status,422);
 assert.equal((await stockAlertsGET(request())).headers.get('cache-control'),'private, no-store');
});

test('per-size thresholds include sold-out and equality with stable paging and color/size ordering',async()=>{
 const baseline=(await alerts()).total;
 await product('zero',0,0); await product('equal',5,5); await product('healthy',6,5);
 for(let n=0;n<20;n++)await product('low-'+String(n).padStart(2,'0'),1,2);
 for(const size of ['XL','S','L'])await db.execute("INSERT INTO inventory_color_sizes VALUES ('tasksix-stock-zero', ?, 0, 0)",[size]);
 await db.execute("INSERT INTO inventory_colors (id,inventory_id,name,hex,image,quantity,warning_quantity,position) VALUES ('tasksix-stock-zero-a','tasksix-stock-zero','Trắng','#ffffff',?,0,0,99)",[Buffer.from([2])]);
 await db.execute("INSERT INTO inventory_color_sizes VALUES ('tasksix-stock-zero-a','M',0,0)");
 const first=await alerts(),second=await alerts();
 assert.equal(first.total,baseline+26);
 assert.deepEqual(first.items,second.items);
 assert.equal((await (await stockAlertsGET(request())).json()).data.items.length,20);
 const fixture=first.items.filter(p=>p.productId.startsWith('tasksix-stock-'));
 assert.equal(fixture.length,26);
 assert.deepEqual(fixture.slice(0,5).map(p=>[p.color,p.size]),[['Đen','S'],['Đen','M'],['Đen','L'],['Đen','XL'],['Trắng','M']]);
 assert.deepEqual(fixture.slice(5,25).map(p=>p.productId),Array.from({length:20},(_,n)=>'tasksix-stock-low-'+String(n).padStart(2,'0')));
 assert.equal(fixture.at(-1).productId,'tasksix-stock-equal');
 assert.equal(first.items.some(p=>p.productId==='tasksix-stock-healthy'),false);
 assert.equal(new Set(first.items.map(p=>JSON.stringify([p.productId,p.color,p.size]))).size,first.total);
 const text=JSON.stringify(first); for(const secret of ['password','email','image','fabric','secret'])assert.equal(text.includes(secret),false);
 await db.execute("UPDATE inventory_color_sizes SET quantity=10 WHERE color_id='tasksix-stock-equal'");
 assert.equal((await alerts()).total,first.total-1);
});

test('storage errors return generic failure without SQL details',async()=>{
 const acquire=db.getConnection;
 db.getConnection=async()=>{throw new Error('SELECT inventory_color_sizes secret');};
 try {
  const response=await stockAlertsGET(request());
  assert.equal(response.status,500); assert.equal(response.headers.get('cache-control'),'private, no-store');
  const body=await response.json(); assert.equal(body.error.code,'STOCK_ALERT_FAILED');
  assert.equal(JSON.stringify(body).includes('inventory_color_sizes'),false);
 } finally {db.getConnection=acquire;}
});
