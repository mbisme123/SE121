export async function register() {
  // `npm run demo:vnpay` runs its own sweeper; this one serves `next dev` only.
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.VNPAY_DEMO === 'dev') {
    const { startDevDemoSweeper } = await import('./lib/vnpay-demo-dev-sweeper');
    startDevDemoSweeper();
  }
}
