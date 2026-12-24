import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
if (!process.env.TEST_DATABASE_URL || !new URL(process.env.TEST_DATABASE_URL).pathname.endsWith('_test')) throw new Error('Dedicated TEST_DATABASE_URL is required');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { getPool } = await import('../../lib/database.ts');
const { createSalesReportService, parseSalesFilters, ReportTotalOverflow, salesDateRange } = await import('../../lib/sales-reports.ts');
const { salesReportReader } = await import('../../lib/sales-report-repository.ts');
const db = getPool();
async function cleanup() {
  await db.execute("DELETE FROM order_lifecycle WHERE order_id IN (SELECT id FROM orders WHERE user_id = 'tasksix-sales-buyer')");
  await db.execute("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id = 'tasksix-sales-buyer')");
  await db.execute("DELETE FROM orders WHERE user_id = 'tasksix-sales-buyer'");
  await db.execute("DELETE FROM users WHERE id = 'tasksix-sales-buyer' OR email = 'tasksix-sales-admin@gmail.com'");
  await db.execute("DELETE FROM inventory WHERE id = 'tasksix-sales-sold-fixture'");
}
await cleanup();
after(async()=>{ await cleanup(); await db.end(); });
const { salesReportGET, salesReportPdfGET } = await import('../../lib/sales-report-api.ts');
const { createManagedUser, createSession } = await import('../../lib/auth-repository.ts');
await db.execute("INSERT INTO users (id,full_name,email,password_hash,role,created_at) VALUES ('tasksix-sales-buyer','Khách thử','sales@gmail.com','secret','CUSTOMER',0)");
const admin=await createManagedUser({fullName:'Quản trị báo cáo',email:'tasksix-sales-admin@gmail.com',passwordHash:'hash',role:'ADMIN',birthDate:'1990-01-01',phone:'0901234567',address:'Địa chỉ riêng'});
const adminCookie=`forme_session=${await createSession(admin.id)}`, buyerCookie=`forme_session=${await createSession('tasksix-sales-buyer')}`;
const request=(query='from=2086-10-14&to=2086-10-14',cookie=adminCookie)=>new Request(`http://local.test/api/admin/reports/sales?${query}`,{headers:{Cookie:cookie}});
async function order(id,date,lines,shipping=30000) {
  const total=lines.reduce((sum,line)=>sum+BigInt(line.price)*BigInt(line.quantity),0n);
  await db.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES (?, 'tasksix-sales-buyer', ?, ?, 'PII-NAME','PII-PHONE','PII-ADDRESS','CASH','PENDING', ?, ?, ?, ?)", [id,id,'secret-hash'.padEnd(64,'0'),total.toString(),shipping.toString(),(total+BigInt(shipping)).toString(),Date.parse(date)]);
  for(const line of lines) await db.execute('INSERT INTO order_items VALUES (?, ?, ?, ?, ?, ?, ?)', [id,line.id,line.name??'Áo đã bán','Đen','M',line.quantity,line.price.toString()]);
}
const service=createSalesReportService(salesReportReader);
const filters=(query='from=2086-10-14&to=2086-10-14')=>parseSalesFilters(new URLSearchParams(query));
await order('a','2086-10-14T00:00:00+07:00',[{id:'shirt',quantity:2,price:200000}]);
await order('b','2086-10-14T23:59:59.999+07:00',[{id:'pants',quantity:1,price:150000}]);
await order('outside','2086-10-15T00:00:00+07:00',[{id:'shirt',quantity:1,price:10}]);

test('sales include only paid VNPay orders but still include unpaid COD', async () => {
  for (const status of ['PENDING', 'PAID', 'EXPIRED', 'REVIEW_REQUIRED']) {
    const id = `online-${status}`;
    await order(id, '2079-03-01T23:59:00+07:00', [{id:'online-product',quantity:1,price:100000}], 0);
    await db.execute("UPDATE orders SET payment_method='VNPAY', payment_status=? WHERE id=?", [status,id]);
  }
  await order('online-cod', '2079-03-01T12:00:00+07:00', [{id:'cod-product',quantity:1,price:100000}], 0);
  const report = await service.report(filters('from=2079-03-01&to=2079-03-01'));
  assert.equal(report.totals.orderCount, 2);
  assert.equal(report.totals.revenue, 200000);
  assert.equal(report.totals.unitsSold, 2);
});

test('spec totals include pending orders once and keep shipping outside profit',async()=>{
  const report=await service.report(filters());
  assert.deepEqual(report.totals,{orderCount:2,unitsSold:3,revenue:550000,shipping:60000,orderTotal:610000,estimatedCost:330000,estimatedProfit:220000});
  assert.deepEqual(report.periods,[{key:'2086-10-14',...report.totals}]);
  assert.equal(report.products.total,2);
  for(const field of ['unitsSold','revenue','estimatedCost','estimatedProfit']) assert.equal(report.products.items.reduce((n,p)=>n+p[field],0),report.totals[field]);
  for(const secret of ['PII-','sales@gmail.com','secret-hash']) assert.equal(JSON.stringify(report).includes(secret),false);
});
test('old orders and per-unit rounding use immutable price and latest snapshot names',async()=>{
  await order('old','2086-10-13T10:00:00+07:00',[{id:'shirt',name:'Tên cũ',quantity:1,price:100000}]);
  await order('round','2086-10-13T11:00:00+07:00',[{id:'small',quantity:3,price:101},{id:'small',quantity:1,price:101}]);
  const report=await service.report(filters('from=2086-10-13&to=2086-10-14&groupBy=month'));
  assert.equal(report.totals.revenue,650404);
  assert.equal(report.totals.estimatedCost,390244);
  assert.equal(report.totals.shipping,120000);
  assert.equal(report.totals.orderCount,4);
  assert.equal(report.products.items.find(p=>p.productId==='shirt').productName,'Áo đã bán');
  assert.equal(report.periods[0].key,'2086-10');
  assert.equal(report.periods[0].estimatedCost,report.totals.estimatedCost);
});
test('validates dates, year extremes, leap days, group/page and repeated queries',async()=>{
  assert.deepEqual(salesDateRange('month','2024-02'),{from:'2024-02-01',to:'2024-02-29'});
  assert.deepEqual(salesDateRange('month','9999-12'),{from:'9999-12-01',to:'9999-12-31'});
  assert.deepEqual(salesDateRange('year','1'),{from:'0001-01-01',to:'0001-12-31'});
  for(const query of ['','from=2086-01-01','from=2086-02-30&to=2086-03-01','from=0000-01-01&to=2086-01-01','from=2086-01-02&to=2086-01-01','from=2086-01-01&to=2086-01-01&groupBy=week','from=2086-01-01&to=2086-01-01&page=0','from=2086-01-01&to=2086-01-01&page=1&page=2','from=2086-01-01&to=2086-01-01&customerId=x']) assert.equal(filters(query),null,query);
  assert.ok(filters('from=0001-01-01&to=9999-12-31'));
  assert.ok(filters('from=2024-02-29&to=2024-02-29'));
  assert.equal(parseSalesFilters(new URLSearchParams('from=2086-01-01&to=2086-01-01&page=1'),true),null);
  const empty=await service.report(filters('from=2090-01-01&to=2090-01-01'));
  assert.ok(Object.values(empty.totals).every(v=>v===0)); assert.deepEqual(empty.periods,[]);
});
test('product paging retains totals and complete export; month/year boundary groups are Vietnam dates',async()=>{
  for(let n=0;n<21;n++) await order(`page-${n}`,'2085-12-31T23:59:59+07:00',[{id:`p-${String(n).padStart(2,'0')}`,quantity:1,price:101}]);
  await order('year-edge','2086-01-01T00:00:00+07:00',[{id:'p-00',name:'Tên mới nhất',quantity:1,price:101}]);
  const f=filters('from=2085-12-31&to=2086-01-01&groupBy=year');
  const first=await service.report(f), second=await service.report({...f,page:2}), exported=await service.report(f,true);
  assert.equal(first.products.items.length,20); assert.equal(second.products.items.length,1); assert.equal(exported.products.items.length,21);
  assert.deepEqual(first.totals,second.totals); assert.equal(first.totals.estimatedCost,1342);
  assert.deepEqual(first.topProducts,second.topProducts);
  assert.equal(first.topProducts.length,10);
  assert.equal(first.topProducts[0].productId,'p-00');
  assert.deepEqual(first.periods.map(p=>[p.key,p.orderCount]),[['2085',21],['2086',1]]);
  assert.equal(first.products.items[0].productName,'Tên mới nhất');
});
test('integer totals beyond MAX_SAFE_INTEGER fail before JSON or PDF can round them',async()=>{
  await order('huge','2080-01-01T00:00:00+07:00',[{id:'huge',quantity:2,price:5000000000000000n}],0);
  await assert.rejects(()=>service.report(filters('from=2080-01-01&to=2080-01-01')),ReportTotalOverflow);
});
test('both endpoints guard before filters, reject PDF page and return private no-store',async()=>{
  for(const handler of [salesReportGET,salesReportPdfGET]) {
    assert.equal((await handler(request('bad=1',''))).status,401);
    assert.equal((await handler(request('bad=1',buyerCookie))).status,403);
    assert.equal((await handler(request('from=bad'))).status,422);
    const overflow=await handler(request('from=2080-01-01&to=2080-01-01'));
    assert.equal(overflow.status,500); assert.equal((await overflow.json()).error.code,'REPORT_TOTAL_OVERFLOW');
    assert.equal(overflow.headers.get('cache-control'),'private, no-store');
  }
  assert.equal((await salesReportPdfGET(request('from=2086-10-14&to=2086-10-14&page=1'))).status,422);
  const response=await salesReportGET(request());
  assert.equal(response.status,200); assert.equal(response.headers.get('cache-control'),'private, no-store');
  assert.equal((await response.json()).data.totals.revenue,550000);
});
test('real PDF embeds Vietnamese font, exports all products and supports empty reports',async()=>{
  await mkdir('project-support/tmp/reports',{recursive:true});
  for(const [name,query] of [['normal','from=2086-10-14&to=2086-10-14'],['empty','from=2090-01-01&to=2090-01-01'],['paging','from=2085-12-31&to=2086-01-01&groupBy=year']]) {
    const response=await salesReportPdfGET(request(query));
    assert.equal(response.status,200); assert.equal(response.headers.get('content-type'),'application/pdf');
    assert.match(response.headers.get('content-disposition'),/attachment; filename="forme-sales-/);
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0,5).toString(),'%PDF-'); assert.match(bytes.toString('latin1'),/\/FontFile2/);
    const pages=(bytes.toString('latin1').match(/\/Type \/Page\b/g)||[]).length;
    if(name==='paging') assert.ok(pages>1); else assert.equal(pages,1,'footer must not create an extra blank page');
    await writeFile(`project-support/tmp/reports/${name}.pdf`,bytes);
  }
});
test('PDF generation does not request fonts or images from the Internet',async()=>{
  const fetch=globalThis.fetch;
  globalThis.fetch=()=>assert.fail('PDF export must be offline');
  try { assert.equal((await salesReportPdfGET(request())).status,200); }
  finally { globalThis.fetch=fetch; }
});
test('storage failures are generic and do not leak SQL, stack or customer data',async()=>{
  const acquire=db.getConnection;
  db.getConnection=async()=>{throw new Error('SELECT order_items PII- storage unavailable');};
  try {
    for(const handler of [salesReportGET,salesReportPdfGET]) {
      const response=await handler(request());
      assert.equal(response.status,500);
      assert.equal(response.headers.get('cache-control'),'private, no-store');
      const text=await response.text();
      for(const secret of ['order_items','SELECT','stack','PII-']) assert.equal(text.includes(secret),false);
    }
  } finally {db.getConnection=acquire;}
});
test('checkout replay, failed checkout and edited/deleted inventory cannot change reported sales',async()=>{
  const { inventoryWriter }=await import('../../lib/inventory-repository.ts');
  const { placeOrder }=await import('../../lib/order-api.ts');
  await inventoryWriter.create('tasksix-sales-sold-fixture',{input:{name:'Áo snapshot chính xác',category:'Áo thun',quantity:2,price:101,fabric:'Cotton',care:'Giặt nhẹ'},colors:[{id:'tasksix-sales-sold-color',name:'Đen',hex:'#000000',image:new Uint8Array([1]),quantity:2,warningQuantity:1,sizes:[{size:'M',quantity:2,warningQuantity:1}]}]});
  const body={idempotencyKey:randomUUID(),paymentMethod:'CASH',fullName:'Người nhận riêng',phone:'0901234567',address:'Địa chỉ riêng',items:[{productId:'tasksix-sales-sold-fixture',color:'Đen',size:'M',quantity:1}]};
  const post=()=>new Request('http://local.test/api/orders',{method:'POST',headers:{Cookie:buyerCookie,Origin:'http://local.test','Content-Type':'application/json'},body:JSON.stringify(body)});
  const today=new Date(Date.now()+7*3600000).toISOString().slice(0,10);
  const f=filters(`from=${today}&to=${today}`);
  const before=(await service.report(f,true)).totals;
  assert.equal((await placeOrder(post())).status,201);
  assert.equal((await placeOrder(post())).status,200);
  const sold=await service.report(f,true);
  assert.equal(sold.totals.orderCount,before.orderCount+1); assert.equal(sold.totals.revenue,before.revenue+101); assert.equal(sold.totals.estimatedCost,before.estimatedCost+61);
  body.idempotencyKey=randomUUID(); body.items[0].quantity=2;
  assert.equal((await placeOrder(post())).status,409);
  await inventoryWriter.update('tasksix-sales-sold-fixture',{input:{name:'Tên mới',category:'Áo thun',quantity:1,price:999,fabric:'Cotton',care:'Giặt nhẹ'},colors:undefined});
  await inventoryWriter.delete('tasksix-sales-sold-fixture');
  const after=await service.report(f,true);
  assert.deepEqual(after.totals,sold.totals);
  assert.deepEqual(after.products,sold.products);
});


test('cancelled orders are excluded and same-time latest names use the order ID tie break',async()=>{
  await order('tasksix-cancelled','2087-01-01T00:00:00+07:00',[{id:'cancelled',quantity:3,price:999}]);
  await db.execute("INSERT INTO order_lifecycle (order_id,status,updated_at,updated_by,cancellation_note) VALUES (?, 'CANCELLED', ?, ?, 'customer cancelled')",['tasksix-cancelled',Date.now(),admin.id]);
  await order('tasksix-tie-z','2087-01-01T00:00:00+07:00',[{id:'ties',name:'Tên cuối',quantity:1,price:101}]);
  await order('tasksix-tie-a','2087-01-01T00:00:00+07:00',[{id:'ties',name:'Tên đầu',quantity:1,price:101}]);
  const report=await service.report(filters('from=2087-01-01&to=2087-01-01'));
  assert.deepEqual(report.totals,{orderCount:2,unitsSold:2,revenue:202,shipping:60000,orderTotal:60202,estimatedCost:122,estimatedProfit:80});
  assert.equal(report.products.items[0].productName,'Tên cuối');
});

test('driver BIGINT shipping and prices remain exact at the safe output boundary',async()=>{
  await order('tasksix-exact','2088-01-01T00:00:00+07:00',[{id:'exact',quantity:1,price:9007199254700001n}],40990n);
  const report=await service.report(filters('from=2088-01-01&to=2088-01-01'));
  assert.equal(report.totals.orderTotal,Number.MAX_SAFE_INTEGER);
  assert.equal(report.totals.revenue,9007199254700001);
  assert.equal(report.totals.estimatedCost,5404319552820001);
  await db.execute("UPDATE orders SET shipping=40991,total=9007199254740992 WHERE id='tasksix-exact'");
  await assert.rejects(()=>service.report(filters('from=2088-01-01&to=2088-01-01')),ReportTotalOverflow);
});
