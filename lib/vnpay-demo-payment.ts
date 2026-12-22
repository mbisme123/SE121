import type {
  DemoPaymentAction,
  DemoPaymentCommand,
  DemoPaymentConfirmation,
  DemoPaymentResolution,
  PaymentStatusView,
} from './payment.ts';
import { paymentRepository } from './payment-repository.ts';
import { isVnpayDemo } from './vnpay-demo.ts';

type ConfirmDemo = (input: DemoPaymentConfirmation, clock: () => number) => Promise<'missing' | 'conflict' | 'completed'>;
type ResolveDemo = (input: DemoPaymentCommand, clock: () => number) => Promise<DemoPaymentResolution>;
type DueDemoRefs = (now: number, limit: number, excludeTxnRefs?: string[]) => Promise<string[]>;

export function demoReturnUrl(status: Pick<PaymentStatusView, 'txnRef' | 'paymentStatus' | 'failureReason'>) {
  const params = new URLSearchParams({ txnRef: status.txnRef });
  if (status.paymentStatus !== 'PAID') {
    params.set('result', status.failureReason ?? 'failure');
  }
  return `/payment/vnpay/return?${params}`;
}

export function createDemoPaymentService(confirm: ConfirmDemo, clock = Date.now) {
  return async (input: DemoPaymentConfirmation) => {
    const kind = await confirm(input, clock);
    if (kind !== 'completed') return { kind } as const;
    const params = new URLSearchParams({ txnRef: input.txnRef });
    if (input.outcome === 'failure') params.set('result', 'failure');
    return { kind, returnUrl: `/payment/vnpay/return?${params}` } as const;
  };
}

export function createDemoPaymentDecisionService(resolve: ResolveDemo, clock = Date.now) {
  async function execute(input: DemoPaymentCommand) {
    const result = await resolve(input, clock);
    if (result.kind !== 'completed') return result;
    return { ...result, returnUrl: demoReturnUrl(result.status) } as const;
  }
  return {
    resolve: execute,
    confirm(txnRef: string, ownerId?: string) {
      return execute({ txnRef, action: 'confirm', ownerId });
    },
    cancel(txnRef: string, ownerId?: string) {
      return execute({ txnRef, action: 'cancel', ownerId });
    },
    expire(txnRef: string, ownerId?: string) {
      return execute({ txnRef, action: 'expire', ownerId });
    },
  };
}

export type DemoSweepSummary = {
  processed: number;
  expired: number;
  skipped: number;
  failed: number;
  failedRefs: string[];
};

export function createDemoExpirySweeper(
  deps: { dueDemoRefs: DueDemoRefs; resolve: ResolveDemo } = {
    dueDemoRefs: paymentRepository.dueDemoRefs,
    resolve: paymentRepository.resolveDemo,
  },
  clock = Date.now,
) {
  return async function sweepExpiredDemoPayments(options: {
    env?: NodeJS.ProcessEnv;
    batchSize?: number;
    maxBatches?: number;
  } = {}): Promise<DemoSweepSummary> {
    const env = options.env ?? process.env;
    if (!isVnpayDemo(env)) {
      return { processed: 0, expired: 0, skipped: 0, failed: 0, failedRefs: [] };
    }
    const batchSize = Math.max(1, Math.min(50, Math.floor(options.batchSize ?? 10)));
    const maxBatches = Math.max(1, Math.min(20, Math.floor(options.maxBatches ?? 1)));
    let processed = 0;
    let expired = 0;
    let skipped = 0;
    let failed = 0;
    const failedRefs: string[] = [];

    for (let batch = 0; batch < maxBatches; batch++) {
      const refs = await deps.dueDemoRefs(clock(), batchSize, failedRefs);
      if (refs.length === 0) break;
      for (const txnRef of refs) {
        processed += 1;
        try {
          const result = await deps.resolve({ txnRef, action: 'expire' }, clock);
          if (result.kind === 'completed' && result.changed && result.status.paymentStatus === 'EXPIRED') {
            expired += 1;
          } else {
            skipped += 1;
          }
        } catch {
          failed += 1;
          failedRefs.push(txnRef);
        }
      }
      if (refs.length < batchSize) break;
    }
    return { processed, expired, skipped, failed, failedRefs };
  };
}

export function parseDemoPaymentAction(input: { action?: unknown; outcome?: unknown } | null): DemoPaymentAction | null {
  if (!input) return null;
  if (input.action === 'confirm' || input.action === 'cancel' || input.action === 'expire') return input.action;
  if (input.action === undefined) {
    if (input.outcome === 'success') return 'confirm';
    if (input.outcome === 'failure') return 'cancel';
  }
  return null;
}

export const getDemoPayment = paymentRepository.demoAttempt;
export const completeDemoPayment = createDemoPaymentService(paymentRepository.confirmDemo);
export const demoPaymentDecisions = createDemoPaymentDecisionService(paymentRepository.resolveDemo);
export const sweepExpiredDemoPayments = createDemoExpirySweeper();
