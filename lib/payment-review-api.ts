import {authService} from "./auth-server.ts";
import {cookieValue,error,noStore,sameOrigin,readJson} from "./http.ts";
import {parseHistoryFilters} from "./order-history.ts";
import {listPaymentReviews,getPaymentReview,listPaymentReconcileRuns} from "./payment-review-repository.ts";
import {resolvePaymentReview} from "./payment-review.ts";
import type {PaymentReviewFilters} from "./payment-review-repository.ts";
import type {PaymentReviewResolution} from "./payment.ts";
async function authorize(request:Request){const user=await authService.session(cookieValue(request));if(!user)return error('UNAUTHORIZED','Vui lòng đăng nhập.',401);if(user.role!=='ADMIN')return error('FORBIDDEN','Bạn không có quyền.',403);return user;}
function filters(query:URLSearchParams):PaymentReviewFilters|null{
 const allowed=new Set(['page','state','resolution','from','to']);
 for(const key of query.keys())if(!allowed.has(key)||query.getAll(key).length!==1)return null;
 const state=query.get('state')??'OPEN',resolution=query.get('resolution');
 if(!['OPEN','RESOLVED','ALL'].includes(state)||(resolution!==null&&(!['NO_CHARGE_CONFIRMED','SANDBOX_REFUND_RECORDED'].includes(resolution)||state==='OPEN')))return null;
 const dates=new URLSearchParams();for(const key of ['page','from','to'])if(query.has(key))dates.set(key,query.get(key)!);
 const parsed=parseHistoryFilters(dates,false);if(!parsed)return null;
 return {page:parsed.page,state:state as PaymentReviewFilters['state'],...(resolution?{resolution:resolution as PaymentReviewResolution}:{}),...(parsed.from!==undefined?{from:parsed.from}:{}),...(parsed.toExclusive!==undefined?{toExclusive:parsed.toExclusive}:{})};
}
const success=(data:unknown)=>Response.json({ok:true,data},{headers:noStore()});
export async function reviewListGET(request:Request){try{const user=await authorize(request);if(user instanceof Response)return user;const parsed=filters(new URL(request.url).searchParams);return parsed?success(await listPaymentReviews(parsed)):error('VALIDATION_ERROR','Bộ lọc không hợp lệ.',422);}catch{return error('PAYMENT_FAILED','Không thể tải giao dịch.',500);}}
type Context={params:Promise<{txnRef:string}>};
export async function reviewDetailGET(request:Request,context:Context){try{const user=await authorize(request);if(user instanceof Response)return user;if(new URL(request.url).searchParams.size)return error('VALIDATION_ERROR','Yêu cầu không hợp lệ.',422);const {txnRef}=await context.params;const data=await getPaymentReview(txnRef);return data?success(data):error('NOT_FOUND','Không tìm thấy giao dịch.',404);}catch{return error('PAYMENT_FAILED','Không thể tải giao dịch.',500);}}
export async function reconcileRunsGET(request:Request){try{const user=await authorize(request);if(user instanceof Response)return user;const q=new URL(request.url).searchParams;if([...q.keys()].some(k=>k!=='limit')||q.getAll('limit').length>1)return error('VALIDATION_ERROR','Bộ lọc không hợp lệ.',422);const raw=q.get('limit')??'10',limit=Number(raw);if(!/^\d+$/.test(raw)||!Number.isInteger(limit)||limit<1||limit>50)return error('VALIDATION_ERROR','Bộ lọc không hợp lệ.',422);return success(await listPaymentReconcileRuns(limit));}catch{return error('PAYMENT_FAILED','Không thể tải lịch đối soát.',500);}}
export async function reviewResolvePOST(request:Request,context:Context){
 try{
  const user=await authorize(request);if(user instanceof Response)return user;
  if(!sameOrigin(request))return error('FORBIDDEN','Yêu cầu không hợp lệ.',403);
  if(new URL(request.url).searchParams.size)return error('VALIDATION_ERROR','Yêu cầu không hợp lệ.',422);
  const value=await readJson(request);if(!value||typeof value!=='object'||Array.isArray(value))return error('VALIDATION_ERROR','Thông tin không hợp lệ.',422);
  const body=value as Record<string,unknown>;
  if(Object.keys(body).length!==2||typeof body.reference!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(body.reference)||(body.resolution!=='NO_CHARGE_CONFIRMED'&&body.resolution!=='SANDBOX_REFUND_RECORDED'))return error('VALIDATION_ERROR','Thông tin không hợp lệ.',422);
  const {txnRef}=await context.params;const result=await resolvePaymentReview({txnRef,resolution:body.resolution,reference:body.reference,actor:user.id,now:Date.now()});
  if(result.kind==='NOT_FOUND')return error('NOT_FOUND','Không tìm thấy giao dịch.',404);
  if(result.kind==='CONFLICT')return error('CONFLICT','Giao dịch đã thay đổi hoặc được xử lý khác.',409);
  return success({kind:result.kind,review:await getPaymentReview(txnRef)});
 }catch{return error('PAYMENT_FAILED','Không thể xử lý giao dịch.',500);}
}
