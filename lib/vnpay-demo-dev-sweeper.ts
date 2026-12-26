import { isVnpayDemo } from './vnpay-demo.ts';
import { sweepExpiredDemoPayments } from './vnpay-demo-payment.ts';

const SWEEP_INTERVAL_MS = 3_000;

/** Cancels overdue simulated transfers and restores stock even when the payment tab was closed. */
export function startDevDemoSweeper() {
  if (!isVnpayDemo(process.env)) return;
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      await sweepExpiredDemoPayments({ batchSize: 10, maxBatches: 2 });
    } catch (cause) {
      console.error('Demo expiry sweep error:', cause instanceof Error ? cause.message : String(cause));
    } finally {
      running = false;
    }
  };
  void sweep();
  setInterval(() => { void sweep(); }, SWEEP_INTERVAL_MS).unref();
}
