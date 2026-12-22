import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { selectDemoLanAddress } from '../lib/vnpay-demo.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error('Run this command through npm.');

const lanMode = process.argv.includes('--lan') || process.env.VNPAY_DEMO_LAN === '1';
let origin = 'http://localhost:3100';
let lanAddress;
if (lanMode) {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter(entry => entry?.family === 'IPv4' && !entry.internal)
    .map(entry => entry.address);
  lanAddress = selectDemoLanAddress(addresses, process.env.VNPAY_DEMO_LAN_ADDRESS);
  if (!lanAddress) throw new Error('No private LAN IPv4 address is available for the LAN QR test.');
  origin = `http://${lanAddress}:3100`;
}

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
        if (body.demo === true && body.mode === (lanMode ? 'lan' : 'localhost')) return;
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
  ...(lanMode ? ['--lan'] : []),
];
const serverEnv = {
  ...process.env,
  ...(lanMode && lanAddress ? { VNPAY_DEMO_LAN_ADDRESS: lanAddress } : {}),
};
const server = spawn(process.execPath, serverArgs, { cwd: root, env: serverEnv, stdio: 'inherit', windowsHide: true });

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
    { ...process.env, PLAYWRIGHT_BASE_URL: origin, VNPAY_DEMO_TEST_MODE: lanMode ? 'lan' : 'localhost' },
  );
} finally {
  server.kill('SIGTERM');
  await new Promise(resolve => server.once('exit', resolve));
}
