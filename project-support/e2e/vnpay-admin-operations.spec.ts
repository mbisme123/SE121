import {expect,test} from '@playwright/test';
test.use({baseURL:process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3100'});
test('admin reviews a Sandbox payment, validates evidence and refreshes after resolution',async({page})=>{
 await page.setViewportSize({width:375,height:812});
 const login=await page.request.post('/api/auth/login',{headers:{Origin:'http://localhost:3100'},data:{email:'test.admin@gmail.com',password:'12345678'}});expect(login.ok()).toBeTruthy();
 let resolved=false;
 const detail={txnRef:'review123',orderId:'order1',amount:130000,paymentStatus:'REVIEW_REQUIRED',orderStatus:'PENDING',updatedAt:1,resolvedAt:null,resolution:null,resolutionRef:null,responseCode:'00',transactionStatus:'01',transactionNo:null,createdAt:1,expiresAt:2,resolvedBy:null,products:[{id:'sku',name:'Áo thử',paymentReviewHold:true}],history:[]};
 await page.route('**/api/admin/payments/reconcile-runs*',route=>route.fulfill({json:{ok:true,data:[]}}));
 await page.route('**/api/admin/payments/reviews**',route=>{
  const path=new URL(route.request().url()).pathname;
  if(path.endsWith('/resolve')){resolved=true;return route.fulfill({json:{ok:true,data:{kind:'RESOLVED',review:{...detail,resolvedAt:Date.now(),resolution:'NO_CHARGE_CONFIRMED',resolutionRef:'CASE_123'}}}});}
  if(path.endsWith('/review123'))return route.fulfill({json:{ok:true,data:detail}});
  return route.fulfill({json:{ok:true,data:{reviews:resolved?[]:[detail],total:resolved?0:1,page:1,totalPages:1}}});
 });
 await page.goto('/admin/payments');
 await expect(page.getByRole('heading',{name:'Thanh toán VNPay Sandbox'})).toBeVisible();
 await page.getByRole('button',{name:/review123/}).click();
 const dialog=page.getByRole('dialog',{name:'Chi tiết giao dịch'});
 await expect(dialog).toContainText('không tự động hoàn tiền');
 await dialog.getByRole('button',{name:'Đóng chi tiết'}).focus();
 await page.keyboard.press('Shift+Tab');
 await expect(dialog.getByRole('button',{name:'Đóng chi tiết'})).not.toBeFocused();
 await dialog.getByLabel('Không thu tiền').check();
 await dialog.getByLabel('Mã hồ sơ Sandbox').fill('CASE_123');
 await expect(dialog.getByRole('button',{name:'Ghi nhận kết quả'})).toBeDisabled();
 await dialog.getByLabel('Tôi đã kiểm tra trực tiếp trên VNPay Sandbox').check();
 await dialog.getByRole('button',{name:'Ghi nhận kết quả'}).click();
 await expect(page.getByText('Không có giao dịch phù hợp.')).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('heading',{name:'Thanh toán VNPay Sandbox'})).toBeFocused();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test('admin can retry review resolution after an API error',async({page})=>{
 const login=await page.request.post('/api/auth/login',{headers:{Origin:'http://localhost:3100'},data:{email:'test.admin@gmail.com',password:'12345678'}});expect(login.ok()).toBeTruthy();
 const detail={txnRef:'retry123',orderId:'order1',amount:130000,paymentStatus:'REVIEW_REQUIRED',orderStatus:'PENDING',updatedAt:1,resolvedAt:null,resolution:null,resolutionRef:null,responseCode:null,transactionStatus:null,transactionNo:null,createdAt:1,expiresAt:2,resolvedBy:null,products:[],history:[]};
 let attempts=0;
 await page.route('**/api/admin/payments/reconcile-runs*',route=>route.fulfill({json:{ok:true,data:[]}}));
 await page.route('**/api/admin/payments/reviews**',route=>{
   const path=new URL(route.request().url()).pathname;
   if(path.endsWith('/resolve')) {attempts++;return attempts===1?route.fulfill({status:409,json:{ok:false,error:{message:'Giao dịch đã thay đổi.'}}}):route.fulfill({json:{ok:true,data:{kind:'RESOLVED',review:{...detail,resolvedAt:1}}}});}
   if(path.endsWith('/retry123'))return route.fulfill({json:{ok:true,data:detail}});
   return route.fulfill({json:{ok:true,data:{reviews:[detail],total:1,page:1,totalPages:1}}});
 });
 await page.goto('/admin/payments');await page.getByRole('button',{name:/retry123/}).click();
 const dialog=page.getByRole('dialog',{name:'Chi tiết giao dịch'});
 await dialog.getByLabel('Ghi nhận hoàn tiền Sandbox').check();await dialog.getByLabel('Mã hồ sơ Sandbox').fill('CASE_2');await dialog.getByLabel('Tôi đã kiểm tra trực tiếp trên VNPay Sandbox').check();
 await dialog.getByRole('button',{name:'Ghi nhận kết quả'}).click();await expect(dialog.getByText('Giao dịch đã thay đổi.')).toBeVisible();
 await dialog.getByRole('button',{name:'Ghi nhận kết quả'}).click();await expect(dialog.getByText('Đã ghi nhận kết quả đối soát Sandbox.')).toBeVisible();expect(attempts).toBe(2);
});

test('customer cannot open the payment operations screen or read its API',async({page})=>{
 const login=await page.request.post('/api/auth/login',{headers:{Origin:'http://localhost:3100'},data:{email:'test.customer1@gmail.com',password:'12345678'}});expect(login.ok()).toBeTruthy();
 const response=await page.request.get('/api/admin/payments/reviews?state=OPEN');expect(response.status()).toBe(403);
 await page.goto('/admin/payments');await expect(page).not.toHaveURL(/\/admin\/payments/);
});
