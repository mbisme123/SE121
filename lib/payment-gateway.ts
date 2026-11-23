import { randomBytes } from "node:crypto";
import { buildVnpayQueryRequest, verifyVnpayQueryResponse, type VnpayConfig } from "./vnpay.ts";

export function createVnpayGateway(config: VnpayConfig, fetcher: typeof fetch = fetch) {
  return {
    async query(attempt: {txnRef:string;createdAt:number;amount:number}): Promise<{kind:'EXPIRED'|'REVIEW'}> {
      try {
        const payload=buildVnpayQueryRequest(config,{requestId:randomBytes(16).toString("hex"),txnRef:attempt.txnRef,transactionDate:attempt.createdAt,createdAt:Date.now(),serverIp:config.serverIp});
        const response=await fetcher(config.queryUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(5000),redirect:'error',cache:'no-store'});
        if (!response.ok) return {kind:'REVIEW'};
        const text=await response.text();
        if (text.length>16384) return {kind:'REVIEW'};
        const body:Record<string,unknown>=JSON.parse(text);
        const verified=verifyVnpayQueryResponse(config,body);
        if (verified.txnRef!==attempt.txnRef || String(verified.amount)!==String(attempt.amount*100)) return {kind:'REVIEW'};
        return {kind:verified.responseCode==='00' && verified.transactionStatus==='02' && body.vnp_TransactionType==='01' ? 'EXPIRED' : 'REVIEW'};
      } catch { return {kind:'REVIEW'}; }
    },
  };
}
