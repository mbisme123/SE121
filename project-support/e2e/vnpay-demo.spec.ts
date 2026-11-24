import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';

test.use({baseURL:'http://localhost:3100'});
test('local VNPay demo confirms only the owner’s simulated payment', async ({page}) => {
  const config=await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo,'Requires npm run demo:vnpay');
  const origin='http://localhost:3100';
  expect((await page.request.post('/api/auth/login',{headers:{Origin:origin},data:{email:'test.customer1@gmail.com',password:'12345678'}})).ok()).toBeTruthy();
  const catalog=await (await page.request.get('/api/catalog')).json();
  const product=catalog.data.products.find((entry:{id:string})=>entry.id==='test-product-01');
  const color=product.colors[0], size=product.sizes.find((entry:string)=>(product.colorSizeQuantities?.[color]?.[entry]??0)>0);
  const checkout=await page.request.post('/api/orders',{headers:{Origin:origin},data:{idempotencyKey:randomUUID(),paymentMethod:'VNPAY',fullName:'Test User',phone:'0900000000',address:'123 Test Street',items:[{productId:product.id,color,size,quantity:1}]}});
  expect(checkout.status()).toBe(201);
  const ref=(await checkout.json()).data.payment.txnRef;
  const crossOrigin=await page.request.post('/api/payments/vnpay/demo',{headers:{Origin:'http://example.test'},data:{txnRef:ref,outcome:'success'}});
  expect(crossOrigin.status()).toBe(403);
  expect((await page.request.post('/api/auth/login',{headers:{Origin:origin},data:{email:'test.customer2@gmail.com',password:'12345678'}})).ok()).toBeTruthy();
  expect((await page.request.post('/api/payments/vnpay/demo',{headers:{Origin:origin},data:{txnRef:ref,outcome:'success'}})).status()).toBe(404);
  expect((await page.request.post('/api/auth/login',{headers:{Origin:origin},data:{email:'test.customer1@gmail.com',password:'12345678'}})).ok()).toBeTruthy();
  await page.goto(`/payment/vnpay/demo?txnRef=${ref}`);
  await expect(page.getByText(/Không có tiền thật/)).toBeVisible();
  await page.getByRole('button',{name:'Mô phỏng thanh toán thành công'}).click();
  await expect(page.getByRole('heading',{name:'Thanh toán thành công'})).toBeVisible();
  expect((await (await page.request.get(`/api/payments/vnpay/status?txnRef=${ref}`)).json()).data.paymentStatus).toBe('PAID');
  const failureOrder=await page.request.post('/api/orders',{headers:{Origin:origin},data:{idempotencyKey:randomUUID(),paymentMethod:'VNPAY',fullName:'Test User',phone:'0900000000',address:'123 Test Street',items:[{productId:product.id,color,size,quantity:1}]}});
  expect(failureOrder.status()).toBe(201);
  const failedRef=(await failureOrder.json()).data.payment.txnRef;
  await page.goto(`/payment/vnpay/demo?txnRef=${failedRef}`);
  await page.getByRole('button',{name:'Mô phỏng thanh toán thất bại'}).click();
  await expect(page.getByRole('heading',{name:'Thanh toán chưa hoàn tất'})).toBeVisible();
  expect((await (await page.request.get(`/api/payments/vnpay/status?txnRef=${failedRef}`)).json()).data.paymentStatus).toBe('PENDING');
});

test('checkout directs the customer to the local demonstration', async ({page}) => {
  const config=await (await page.request.get('/api/payments/vnpay/availability')).json();
  test.skip(!config.demo,'Requires npm run demo:vnpay');
  const product={id:'vnpay-test-sku',name:'Áo thử',category:'Áo',gender:'Nam',price:100000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:3};
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products:[product],events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER',fullName:'Khách',email:'test@example.com'}}}}));
  await page.route('**/api/orders',route=>route.fulfill({json:{data:{order:{id:'online-order',total:130000,paymentMethod:'VNPAY',paymentStatus:'PENDING'},payment:{provider:'VNPAY',txnRef:'demo123',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?sample=1',expiresAt:Date.now()+900000}}}}));
  await page.goto('/cart');
  await page.evaluate(()=>localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'vnpay-test-sku',color:'Blue',size:'S',quantity:1}])));
  await page.reload(); await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen'); await page.locator('input[name="phone"]').fill('0901234567'); await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio',{name:/VNPay giả lập/}).check();
  await page.getByRole('button',{name:/Thanh toán qua VNPay/}).click();
  await expect(page.getByRole('heading',{name:'Thanh toán VNPay giả lập'})).toBeVisible();
});
