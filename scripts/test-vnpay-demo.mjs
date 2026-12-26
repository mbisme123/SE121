import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this command through npm.');

if (process.argv.includes('--lan')) {
  throw new Error('Tùy chọn --lan đã bị gỡ. Chạy npm run test:vnpay-demo để kiểm thử trên localhost.');
}

const port = process.env.PORT || '3100';
const origin = 'http://localhost:' + port;

function run(args, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
    child.on('error', reject);
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`Command failed with exit code ${code ?? 'unknown'}`)));
  });
}

async function ready() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${origin}/api/payments/vnpay/availability`, { cache: 'no-store' });
      if (response.ok) {
        const body = await response.json();
        if (body.demo === true) return;
      }
    } catch {
      /* Server is still starting. */
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('VNPay demo server did not become ready.');
}

await run([npmCli, 'run', 'build']);
await run([npmCli, 'run', 'db:test:reset']);

const serverArgs = [
  '--experimental-strip-types',
  fileURLToPath(new URL('./run-test-app.mjs', import.meta.url)),
  '--vnpay-demo',
];
const server = spawn(process.execPath, serverArgs, { cwd: root, env: process.env, stdio: 'inherit', windowsHide: true });

try {
  await ready();
  await run(
    [
      fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url)),
      'test',
      '--config',
      'project-support/playwright.config.ts',
      '--project=chromium',
      'project-support/e2e/vnpay-demo.spec.ts',
    ],
    { ...process.env, PLAYWRIGHT_BASE_URL: origin },
  );
} finally {
  server.kill('SIGTERM');
  await new Promise(resolve => server.once('exit', resolve));
}
