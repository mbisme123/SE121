import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
if (!process.env.TEST_DATABASE_URL) throw new Error("TEST_DATABASE_URL is required");
if (!new URL(process.env.TEST_DATABASE_URL).pathname.endsWith("_test")) throw new Error("Tests require a dedicated _test database");
if (process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname === new URL(process.env.TEST_DATABASE_URL).pathname) throw new Error("Test and development databases must differ");
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const { listCustomerOrders, customerOrderDetail, listAdminOrders, adminOrderDetail } = await import("../../lib/order-history-api.ts");
const { parseHistoryFilters, createOrderHistoryService } = await import("../../lib/order-history.ts");
const { getPool } = await import("../../lib/database.ts");
const { createUser, createManagedUser, createSession } = await import("../../lib/auth-repository.ts");
const { placeOrder } = await import("../../lib/order-api.ts");
const { inventoryWriter } = await import("../../lib/inventory-repository.ts");
const { orderHistoryReader } = await import("../../lib/order-history-repository.ts");
const db = getPool();
async function cleanup() {
  await db.execute("DELETE FROM order_lifecycle WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'taskfive-history-%'))");
  await db.execute("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'taskfive-history-%'))");
  await db.execute("DELETE FROM orders WHERE user_id IN (SELECT id FROM users WHERE email LIKE 'taskfive-history-%')");
  await db.execute("DELETE FROM users WHERE email LIKE 'taskfive-history-%'");
  await db.execute("DELETE FROM inventory WHERE id = 'taskfive-history-snapshot-product'");
}
await cleanup();
after(async () => { await cleanup(); await db.end(); });
const first = await createUser({ fullName:"Khách đầu", email:"taskfive-history-history.first@gmail.com", passwordHash:"secret-hash" });
const second = await createUser({ fullName:"Khách sau", email:"taskfive-history-history.second@gmail.com", passwordHash:"secret-hash" });
const admin = await createManagedUser({ fullName:"Admin lịch sử", email:"taskfive-history-history.admin@gmail.com", passwordHash:"secret-hash", role:"ADMIN", birthDate:"1990-01-01", phone:"0901234567", address:"Địa chỉ admin" });
const cookies = await Promise.all([first,second,admin].map(async user=>`forme_session=${await createSession(user.id)}`));
const origin = "http://local.test";
const request = (query="",cookie=cookies[0]) => new Request(`${origin}/api/orders${query}`, { headers:{Cookie:cookie} });
const context = id => ({params:Promise.resolve({id})});
async function seed(id,userId,createdAt,lines=1) {
  await db.execute("INSERT INTO orders (id,user_id,idempotency_key,request_hash,full_name,phone,address,payment_method,payment_status,subtotal,shipping,total,created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'CASH', 'PENDING', ?, ?, ?, ?)", [id,userId,randomUUID(),"private-request-hash".padEnd(64,"0"),"Người nhận riêng","0901234567","Địa chỉ giao riêng",lines*100000,30000,lines*100000+30000,createdAt]);
  for(let n=0;n<lines;n++) await db.execute("INSERT INTO order_items VALUES (?, ?, ?, ?, ?, ?, ?)", [id,`deleted-${n}`,"Áo snapshot",n ? "Trắng":"Đen","M",1,100000]);
}
const stamp = Date.parse("2076-10-14T00:00:00+07:00");
await seed("owned",first.id,stamp,2);
await seed("other",second.id,stamp+1);
const data = async response => (await response.json()).data;

test("admin customer options are plain objects serializable by React server components", async () => {
  const options = (await orderHistoryReader.customers()).filter(user => [first.id, second.id].includes(user.id));
  assert.equal(options.length, 2);
  for (const customer of options) assert.equal(Object.getPrototypeOf(customer), Object.prototype);
});

test("history checks authentication/role before filters and rejects choosing another customer", async () => {
  for(const handler of [listCustomerOrders,listAdminOrders]) assert.equal((await handler(request("?page=bad",""))).status,401);
  assert.equal((await listCustomerOrders(request("",cookies[2]))).status,403);
  assert.equal((await listAdminOrders(request("",cookies[0]))).status,403);
  assert.equal((await customerOrderDetail(request("",""),context("owned"))).status,401);
  assert.equal((await adminOrderDetail(request(),context("owned"))).status,403);
  assert.equal((await listCustomerOrders(request(`?customerId=${second.id}`))).status,422);
  for(const query of ["?from=2076-02-30","?from=0000-01-01","?from=2076-10-15&to=2076-10-14","?page=0","?page=1.5","?page=1000001","?page=1&page=2","?from=2076-10-14&from=2076-10-14","?unknown=1","?page=","?from=","?to=2076-2-01"])
    assert.equal((await listCustomerOrders(request(query))).status,422,query);
  for(const query of ["?customerId=",`?customerId=${"x".repeat(101)}`,"?customerId=x&customerId=y"])
    assert.equal((await listAdminOrders(request(query,cookies[2]))).status,422);
  assert.equal((await customerOrderDetail(request("?page=1"),context("owned"))).status,422);
});

test("customer list/detail are scoped in SQL; foreign and missing IDs both return 404", async () => {
  const response = await listCustomerOrders(request());
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"no-store");
  const page = await data(response);
  assert.equal(page.total,1);
  assert.deepEqual(page.orders.map(o=>o.id),["owned"]);
  assert.equal(page.orders[0].itemQuantity,2);
  assert.equal(page.orders[0].total,230000);
  const detail = (await data(await customerOrderDetail(request(),context("owned")))).order;
  assert.deepEqual(detail.recipient,{fullName:"Người nhận riêng",phone:"0901234567",address:"Địa chỉ giao riêng"});
  assert.equal(detail.items.length,2);
  assert.equal(detail.items[0].lineTotal,100000);
  assert.equal(detail.paymentStatus,"PENDING");
  for(const payload of [page,detail]) {
    const serialized=JSON.stringify(payload);
    for(const secret of ["request_hash","private-request-hash","password","token","cost","profit","customer","history.second@gmail.com","secret-hash"])
      assert.equal(serialized.includes(secret),false,secret);
  }
  assert.equal((await customerOrderDetail(request(),context("other"))).status,404);
  assert.equal((await customerOrderDetail(request(),context("missing"))).status,404);
});

test("admin sees all buyers, filters correctly, and does not duplicate multi-line totals", async () => {
  const page = await data(await listAdminOrders(request("?from=2076-10-14&to=2076-10-14",cookies[2])));
  assert.equal(page.total,2);
  assert.equal(page.orders.reduce((sum,o)=>sum+o.total,0),360000);
  const filtered = await data(await listAdminOrders(request(`?customerId=${first.id}`,cookies[2])));
  assert.equal(filtered.total,1);
  assert.deepEqual(filtered.orders[0].customer,{id:first.id,fullName:first.fullName,email:first.email});
  const detail = (await data(await adminOrderDetail(request("",cookies[2]),context("other")))).order;
  assert.equal(detail.customer.id,second.id);
  assert.notEqual(detail.customer.fullName,detail.recipient.fullName);
  assert.equal((await data(await listAdminOrders(request("?customerId=missing",cookies[2])))).total,0);
  assert.equal((await data(await listAdminOrders(request("?customerId=%27%20OR%201%3D1",cookies[2])))).total,0);
});

test("calendar filters use inclusive Vietnam dates and exclude next midnight", async () => {
  await seed("just-before",second.id,stamp-1);
  await seed("end-of-day",second.id,stamp+86400000-1);
  await seed("next-midnight",second.id,stamp+86400000);
  const page = await data(await listAdminOrders(request(`?customerId=${second.id}&from=2076-10-14&to=2076-10-14`,cookies[2])));
  assert.deepEqual(page.orders.map(o=>o.id),["end-of-day","other"]);
  assert.equal((await data(await listCustomerOrders(request("?from=2076-10-14&to=2076-10-14")))).orders[0].id,"owned");
  assert.equal(parseHistoryFilters(new URLSearchParams("from=0001-01-01&to=9999-12-31"),false) !== null,true);
  assert.equal(parseHistoryFilters(new URLSearchParams("from=1900-02-29"),false),null);
  assert.notEqual(parseHistoryFilters(new URLSearchParams("from=2000-02-29"),false),null);
  const upper = await data(await listAdminOrders(request(`?customerId=${second.id}&to=2076-10-13`,cookies[2])));
  assert.deepEqual(upper.orders.map(o=>o.id),["just-before"]);
  assert.equal((await data(await listCustomerOrders(request("?from=2100-01-01")))).total,0);
});

test("20-per-page stable tie ordering and page beyond last returns empty", async () => {
  const buyer=await createUser({fullName:"Khách phân trang",email:"taskfive-history-paging@gmail.com",passwordHash:"fixture"});
  const cookie=`forme_session=${await createSession(buyer.id)}`;
  for(let n=0;n<21;n++) await seed(`page-${String(n).padStart(2,"0")}`,buyer.id,stamp);
  const firstPage=await data(await listCustomerOrders(request("",cookie)));
  const next=await data(await listCustomerOrders(request("?page=2",cookie)));
  assert.equal(firstPage.total,21);
  assert.equal(firstPage.totalPages,2);
  assert.equal(firstPage.orders.length,20);
  assert.deepEqual(firstPage.orders.map(o=>o.id),Array.from({length:20},(_,i)=>`page-${String(20-i).padStart(2,"0")}`));
  assert.equal(next.orders[0].id,"page-00");
  assert.deepEqual((await data(await listCustomerOrders(request("?page=3",cookie)))).orders,[]);
  assert.equal((await data(await listCustomerOrders(request("?from=2100-01-01",cookie)))).totalPages,1);
});

test("checkout retries and deleted inventory preserve a single immutable history snapshot", async () => {
  const color={id:"taskfive-history-snapshot-color",name:"Đen",hex:"#000000",image:new Uint8Array([1]),quantity:3,warningQuantity:1,sizes:[{size:"M",quantity:3,warningQuantity:1}]};
  await inventoryWriter.create("taskfive-history-snapshot-product",{input:{name:"Tên hàng gốc",category:"Áo thun",quantity:3,price:249000,fabric:"Cotton",care:"Giặt nhẹ"},colors:[color]});
  const body={idempotencyKey:randomUUID(),paymentMethod:"CASH",fullName:"Người nhận mới",phone:"0901234567",address:"Địa chỉ mới",items:[{productId:"taskfive-history-snapshot-product",color:"Đen",size:"M",quantity:1}]};
  const post=()=>new Request(`${origin}/api/orders`,{method:"POST",headers:{Origin:origin,Cookie:cookies[0],"Content-Type":"application/json"},body:JSON.stringify(body)});
  const created=await data(await placeOrder(post()));
  const id=created.order.id;
  const before=(await data(await customerOrderDetail(request(),context(id)))).order;
  await inventoryWriter.update("taskfive-history-snapshot-product",{input:{name:"Tên đổi",category:"Áo thun",quantity:2,price:999000,fabric:"Cotton",care:"Giặt nhẹ"},colors:undefined});
  await inventoryWriter.delete("taskfive-history-snapshot-product");
  assert.equal((await placeOrder(post())).status,200);
  assert.deepEqual((await data(await customerOrderDetail(request(),context(id)))).order,before);
  assert.equal(before.items[0].productName,"Tên hàng gốc");
  assert.equal(before.items[0].unitPrice,249000);
  const [rows] = await db.execute("SELECT count(*) AS n FROM orders WHERE id=?", [id]);
  assert.equal(rows[0].n,"1");
});

test("service uses independent reader and derives customer scope from authenticated actor", async () => {
  const calls=[];
  const service=createOrderHistoryService({async list(scope,filters){calls.push([scope,filters]);return {orders:[],total:0,page:1,totalPages:1};},async detail(scope,id){calls.push([scope,id]);return null;},async customers(){calls.push("customers");return [];}});
  assert.equal(await service.list(first,new URLSearchParams(`customerId=${second.id}`)),null);
  assert.equal(calls.length,0);
  await service.list(first,new URLSearchParams());
  assert.deepEqual(calls[0][0],{role:"CUSTOMER",customerId:first.id});
  await service.detail(first,"owned");
  assert.deepEqual(calls[1],[{role:"CUSTOMER",customerId:first.id},"owned"]);
  await service.customers(first);
  assert.equal(calls.length,2);
});

test("history rejects unsafe persisted amounts with generic no-store errors", async () => {
  await db.execute("UPDATE orders SET subtotal = 9007199254740992, total = 9007199254770992 WHERE id = 'owned'");
  try {
    const response=await listCustomerOrders(request());
    assert.equal(response.status,500);
    assert.equal(response.headers.get("cache-control"),"no-store");
    const body=await response.json();
    assert.equal(body.error.code,"ORDER_HISTORY_FAILED");
    assert.equal(JSON.stringify(body).includes("order_items"),false);
  } finally { await db.execute("UPDATE orders SET subtotal = 200000, total = 230000 WHERE id = 'owned'"); }
});
