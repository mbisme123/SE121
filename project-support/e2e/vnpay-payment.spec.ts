import { expect, test } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
test.use({baseURL:process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3100'});
test('invalid VNPay return never reveals an order', async ({page}) => {
  await page.goto('/payment/vnpay/return?vnp_TxnRef=invalid');
  await expect(page.getByRole('heading',{name:'Không thể xác minh giao dịch'})).toBeVisible();
  await expect(page.getByText('Mã đơn')).toHaveCount(0);
});

test('checkout defaults to COD and disables unavailable VNPay', async ({page}) => {
  const product={id:'vnpay-test-sku',name:'Áo thử',category:'Áo',gender:'Nam',price:100000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:3};
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products:[product],events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER',fullName:'Khách',email:'test@example.com'}}}}));
  await page.route('**/api/payments/vnpay/availability',route=>route.fulfill({json:{available:false}}));
  await page.goto('/cart');
  await page.evaluate(()=>localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'vnpay-test-sku',color:'Blue',size:'S',quantity:1}])));
  await page.reload();
  await page.locator('.cart-summary > button').click();
  await expect(page.getByRole('radio',{name:/COD/})).toBeChecked();
  await expect(page.getByRole('radio',{name:/VNPay Sandbox/})).toBeDisabled();
  await expect(page.getByText('Thanh toán VNPay hiện chưa khả dụng.')).toBeVisible();
});

test('sandbox checkout clears the cart only after order creation and redirects', async ({page}) => {
  const product={id:'vnpay-test-sku',name:'Áo thử',category:'Áo',gender:'Nam',price:100000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:3};
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products:[product],events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER',fullName:'Khách',email:'test@example.com'}}}}));
  await page.route('**/api/payments/vnpay/availability',route=>route.fulfill({json:{available:true}}));
  let method='';
  await page.route('**/api/orders',route=>{method=route.request().postDataJSON().paymentMethod;return route.fulfill({json:{data:{order:{id:'online-order',total:130000,paymentMethod:'VNPAY',paymentStatus:'PENDING'},payment:{provider:'VNPAY',txnRef:'20261122abcdef',paymentUrl:'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?sample=1',expiresAt:Date.now()+900000}}}});});
  await page.route('https://sandbox.vnpayment.vn/**',route=>route.fulfill({contentType:'text/html',body:'Sandbox mock'}));
  await page.goto('/cart');
  await page.evaluate(()=>localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'vnpay-test-sku',color:'Blue',size:'S',quantity:1}])));
  await page.reload(); await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen');
  await page.locator('input[name="phone"]').fill('0901234567');
  await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio',{name:/VNPay Sandbox/}).check();
  await page.getByRole('button',{name:/Thanh toán qua VNPay/}).click();
  await expect(page).toHaveURL('https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?sample=1');
  expect(method).toBe('VNPAY');
  await page.goBack();
  expect(await page.evaluate(()=>localStorage.getItem('forme-cart:user:A'))).toBe('[]');
  expect(await page.evaluate(()=>sessionStorage.getItem('forme-vnpay:A'))).toBe('20261122abcdef');
});

test('malformed VNPay success retains the original pending checkout', async ({page}) => {
  const product={id:'vnpay-test-sku',name:'Áo thử',category:'Áo',gender:'Nam',price:100000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:3};
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products:[product],events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER',fullName:'Khách',email:'test@example.com'}}}}));
  await page.route('**/api/payments/vnpay/availability',route=>route.fulfill({json:{available:true}}));
  await page.route('**/api/orders',route=>route.fulfill({json:{data:{order:{id:'incomplete-order',total:130000}}}}));
  await page.goto('/cart');
  await page.evaluate(()=>localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'vnpay-test-sku',color:'Blue',size:'S',quantity:1}])));
  await page.reload(); await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen'); await page.locator('input[name="phone"]').fill('0901234567'); await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio',{name:/VNPay Sandbox/}).check(); await page.getByRole('button',{name:/Thanh toán qua VNPay/}).click();
  await expect(page.getByRole('button',{name:/Thử lại xác nhận đơn/})).toBeVisible();
  expect(await page.evaluate(()=>sessionStorage.getItem('forme-checkout:A'))).not.toBeNull();
  expect(await page.evaluate(()=>localStorage.getItem('forme-cart:user:A'))).not.toBe('[]');
});

test('an unavailable first VNPay request lets the customer return to COD without losing cart', async ({page}) => {
  const product={id:'vnpay-test-sku',name:'Áo thử',category:'Áo',gender:'Nam',price:100000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:3};
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products:[product],events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER'}}}}));
  await page.route('**/api/payments/vnpay/availability',route=>route.fulfill({json:{available:true}}));
  await page.route('**/api/orders',route=>route.fulfill({status:503,json:{ok:false,error:{code:'PAYMENT_UNAVAILABLE',message:'Thanh toán VNPay hiện chưa khả dụng.'}}}));
  await page.goto('/cart');
  await page.evaluate(()=>localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'vnpay-test-sku',color:'Blue',size:'S',quantity:1}])));
  await page.reload(); await page.locator('.cart-summary > button').click();
  await page.locator('input[name="name"]').fill('An Nguyen'); await page.locator('input[name="phone"]').fill('0901234567'); await page.locator('input[name="address"]').fill('123 Test Street');
  await page.getByRole('radio',{name:/VNPay Sandbox/}).check(); await page.getByRole('button',{name:/Thanh toán qua VNPay/}).click();
  await expect(page.getByRole('radio',{name:/COD/})).toBeChecked();
  await expect(page.getByText('Thanh toán VNPay hiện chưa khả dụng.').first()).toBeVisible();
  expect(await page.evaluate(()=>sessionStorage.getItem('forme-checkout:A'))).toBeNull();
  expect(await page.locator('.cart-item').count()).toBe(1);
});

test('an unavailable VNPay retry keeps an uncertain checkout for the same account', async ({page}) => {
  const product={id:'vnpay-test-sku',name:'Áo thử',category:'Áo',gender:'Nam',price:100000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:3};
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products:[product],events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER'}}}}));
  await page.route('**/api/payments/vnpay/availability',route=>route.fulfill({json:{available:false}}));
  await page.route('**/api/orders',route=>route.fulfill({status:503,json:{ok:false,error:{code:'PAYMENT_UNAVAILABLE'}}}));
  await page.addInitScript(()=>sessionStorage.setItem('forme-checkout:A',JSON.stringify({userId:'A',input:{idempotencyKey:'12345678-1234-1234-1234-123456789abc',paymentMethod:'VNPAY',fullName:'Test User',phone:'0900000000',address:'123 Test Street',items:[{productId:'vnpay-test-sku',color:'Blue',size:'S',quantity:1}]}})));
  await page.goto('/cart');
  await page.getByRole('button',{name:/Thử lại xác nhận đơn/}).click();
  await expect(page.getByRole('button',{name:/Thử lại xác nhận đơn/})).toBeVisible();
  expect(await page.evaluate(()=>sessionStorage.getItem('forme-checkout:A'))).not.toBeNull();
});

test('signed sandbox IPN confirms an order; Return alone stays pending', async ({page}) => {
  const availability=await page.request.get('/api/payments/vnpay/availability');
  test.skip(!(await availability.json()).available, 'Requires the local fake VNPay test configuration');
  const origin='http://localhost:3100';
  const login=await page.request.post('/api/auth/login',{headers:{Origin:origin},data:{email:'test.customer1@gmail.com',password:'12345678'}});
  expect(login.ok()).toBeTruthy();
  const catalog=await (await page.request.get('/api/catalog')).json();
  const product=catalog.data.products.find((entry:{id:string})=>entry.id==='test-product-01');
  const color=product.colors[0], size=product.sizes.find((entry:string)=>(product.colorSizeQuantities?.[color]?.[entry]??0)>0);
  const input={idempotencyKey:randomUUID(),paymentMethod:'VNPAY',fullName:'Test User',phone:'0900000000',address:'123 Test Street',items:[{productId:product.id,color,size,quantity:1}]};
  const checkout=await page.request.post('/api/orders',{headers:{Origin:origin},data:input});
  expect(checkout.status()).toBe(201);
  const data=(await checkout.json()).data;
  const params=new URLSearchParams({vnp_Amount:String(data.order.total*100),vnp_ResponseCode:'00',vnp_TmnCode:'TEST1234',vnp_TransactionNo:'987654321',vnp_TransactionStatus:'00',vnp_TxnRef:data.payment.txnRef});
  const canonical=[...params].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g,'+')}`).join('&');
  params.set('vnp_SecureHash',createHmac('sha512','test-only-secret').update(canonical).digest('hex'));
  await page.goto(`/payment/vnpay/return?${params}`);
  await expect(page.getByRole('heading',{name:'Đang chờ xác nhận thanh toán'})).toBeVisible();
  const before=await (await page.request.get(`/api/payments/vnpay/status?txnRef=${data.payment.txnRef}`)).json();
  expect(before.data.paymentStatus).toBe('PENDING');
  const ipn=await page.request.get(`/api/payments/vnpay/ipn?${params}`);
  expect((await ipn.json()).RspCode).toBe('00');
  await expect(page.getByRole('heading',{name:'Thanh toán thành công'})).toBeVisible({timeout:10000});
  await page.goto('/account/orders');
  await expect(page.getByText(/VNPay · Đã thanh toán/).first()).toBeVisible();
});

test('expired payment restores eligible products without replacing the new cart', async ({page}) => {
  const availability=await page.request.get('/api/payments/vnpay/availability');
  test.skip(!(await availability.json()).available, 'Requires the local fake VNPay test configuration');
  const products=[{id:'old-sku',name:'Old item',category:'Áo',gender:'Nam',price:120000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:2},{id:'new-sku',name:'New item',category:'Áo',gender:'Nam',price:50000,image:'/favicon.ico',colors:['Black'],sizes:['M'],quantity:3}];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER'}}}}));
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products,events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/payments/vnpay/status?**',route=>route.fulfill({json:{data:{txnRef:'20261122abc',orderId:'expired-test',paymentMethod:'VNPAY',paymentStatus:'EXPIRED',orderStatus:'CANCELLED',expiresAt:1,paidAt:null}}}));
  await page.route('**/api/orders/expired-test',route=>route.fulfill({json:{data:{order:{paymentStatus:'EXPIRED',orderStatus:'CANCELLED',items:[{productId:'old-sku',color:'Blue',size:'S',quantity:1,unitPrice:100000}]}}}}));
  await page.addInitScript(()=>localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'new-sku',color:'Black',size:'M',quantity:1}])));
  const params=new URLSearchParams({vnp_Amount:'13000000',vnp_ResponseCode:'00',vnp_TmnCode:'TEST1234',vnp_TransactionNo:'456789',vnp_TransactionStatus:'00',vnp_TxnRef:'20261122abc'});
  const canonical=[...params].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>`${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%20/g,'+')}`).join('&');
  params.set('vnp_SecureHash',createHmac('sha512','test-only-secret').update(canonical).digest('hex'));
  await page.goto(`/payment/vnpay/return?${params}`);
  await expect(page.getByRole('heading',{name:'Giao dịch đã hết hạn'})).toBeVisible();
  await page.getByRole('button',{name:'Thêm lại vào giỏ'}).dblclick();
  await expect(page.getByRole('status').filter({hasText:'Đã thêm'})).toContainText('Giá hiện tại đã thay đổi');
  const cart=await page.evaluate(()=>JSON.parse(localStorage.getItem('forme-cart:user:A') || '[]'));
  expect(cart).toEqual([{productId:'new-sku',color:'Black',size:'M',quantity:1},{productId:'old-sku',color:'Blue',size:'S',quantity:1}]);
});

test('adding back from cart recovery immediately updates the visible cart', async ({page}) => {
  const products=[{id:'old-sku',name:'Old item',category:'Áo',gender:'Nam',price:120000,image:'/favicon.ico',colors:['Blue'],sizes:['S'],quantity:2},{id:'new-sku',name:'New item',category:'Áo',gender:'Nam',price:50000,image:'/favicon.ico',colors:['Black'],sizes:['M'],quantity:3}];
  await page.route('**/api/auth/session',route=>route.fulfill({json:{data:{user:{id:'A',role:'CUSTOMER'}}}}));
  await page.route('**/api/catalog',route=>route.fulfill({json:{data:{products,events:[],serverTime:Date.now(),nextChangeAt:null}}}));
  await page.route('**/api/payments/vnpay/status?**',route=>route.fulfill({json:{data:{txnRef:'20261122abc',orderId:'expired-test',paymentMethod:'VNPAY',paymentStatus:'EXPIRED',orderStatus:'CANCELLED',expiresAt:1,paidAt:null}}}));
  await page.route('**/api/orders/expired-test',route=>route.fulfill({json:{data:{order:{paymentStatus:'EXPIRED',orderStatus:'CANCELLED',items:[{productId:'old-sku',color:'Blue',size:'S',quantity:1,unitPrice:120000}]}}}}));
  await page.addInitScript(()=>{localStorage.setItem('forme-cart:user:A',JSON.stringify([{productId:'new-sku',color:'Black',size:'M',quantity:1}]));sessionStorage.setItem('forme-vnpay:A','20261122abc');});
  await page.goto('/cart');
  await page.getByRole('button',{name:'Thêm lại vào giỏ'}).click();
  await expect(page.locator('.cart-item')).toHaveCount(2);
  await expect(page.getByRole('heading',{name:'Giỏ hàng'})).toContainText('(2)');
});
