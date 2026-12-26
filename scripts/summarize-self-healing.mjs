import { readdir, readFile, realpath } from 'node:fs/promises';
import { resolve, relative, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function calculateHealingMetrics(records, options = {}) {
  const attempts = records.filter(record => ['HEALED', 'BUSINESS_FAIL', 'FALSE_HEALING', 'FAIL'].includes(record.status));
  const accepted = attempts.filter(record => ['HEALED', 'BUSINESS_FAIL'].includes(record.status) || record.accepted === true);
  const falseAccepted = accepted.filter(record => record.status === 'FALSE_HEALING');
  const refusalCases = attempts.filter(record => typeof record.refusalExpected === 'boolean' && typeof record.refused === 'boolean');
  const latencies = attempts.map(record => record.timings?.totalMs).filter(value => typeof value === 'number' && Number.isFinite(value) && value >= 0).sort((a, b) => a - b);
  const tokenValues = attempts.map(record => record.tokens).filter(value => typeof value === 'number' && Number.isFinite(value) && value >= 0);
  const middle = Math.floor(latencies.length / 2);
  return {
    brokenLocators: attempts.length,
    healingSuccessRate: attempts.length ? attempts.filter(record => record.status === 'HEALED').length / attempts.length : null,
    falseHealingRate: accepted.length ? falseAccepted.length / accepted.length : null,
    refusalAccuracy: refusalCases.length ? refusalCases.filter(record => record.refusalExpected === record.refused).length / refusalCases.length : null,
    medianLatencyMs: latencies.length ? (latencies.length % 2 ? latencies[middle] : (latencies[middle - 1] + latencies[middle]) / 2) : null,
    p95LatencyMs: latencies.length ? latencies[Math.ceil(latencies.length * 0.95) - 1] : null,
    averageTokens: tokenValues.length ? tokenValues.reduce((sum, value) => sum + value, 0) / tokenValues.length : null,
    estimatedCostUsd: tokenValues.length && Number.isFinite(options.usdPerMillionTokens) && options.usdPerMillionTokens >= 0 ? tokenValues.reduce((sum, value) => sum + value, 0) * options.usdPerMillionTokens / 1_000_000 : null,
  };
}

async function main() {
  const root = await realpath(resolve('project-support/self-healing-results'));
  const directory = await realpath(resolve(process.argv[2] ?? root));
  const path = relative(root, directory);
  if (path.startsWith('..') || isAbsolute(path)) throw new Error('Report directory must be inside the report root');
  const files = (await readdir(directory, { withFileTypes: true })).filter(entry => entry.isFile() && entry.name.endsWith('.json'));
  const records = await Promise.all(files.map(async file => JSON.parse(await readFile(join(directory, file.name), 'utf8'))));
  const price = process.env.SELF_HEALING_USD_PER_MILLION_TOKENS;
  if (price !== undefined && (!price.trim() || !Number.isFinite(Number(price)) || Number(price) < 0)) throw new Error('Invalid SELF_HEALING_USD_PER_MILLION_TOKENS');
  const metrics = calculateHealingMetrics(records, price === undefined ? {} : { usdPerMillionTokens: Number(price) });
  console.table(metrics);
  console.log(JSON.stringify(metrics, null, 2));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(`Summary failed: ${error.message}`); process.exitCode = 1; });
