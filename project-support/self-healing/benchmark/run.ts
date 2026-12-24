import { chromium, type Page } from '@playwright/test';
import { appendFileSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { loadSelfHealingConfig } from '../config.ts';
import { clearCandidateMarkers, extractCandidates } from '../candidate-extractor.ts';
import { HealingError } from '../errors.ts';
import { FakeLlmClient, OpenAiCompatibleLlmClient } from '../llm-client.ts';
import { validateHealingDecision } from '../locator-validator.ts';
import { mutate, scenarios } from './fixtures.ts';
import { ruleDecision } from './rules.ts';

const arms = ['A', 'B', 'C', 'D'] as const;
const limit = 70;
const threshold = 0.8;
const phase = process.argv[2];
if (process.argv.length !== 3 || !['check', 'pilot', 'measure'].includes(phase)) {
  throw new Error('Choose check, pilot or measure explicitly.');
}
const fake = phase === 'check';
const config = fake ? null : loadSelfHealingConfig({ ...process.env, SELF_HEALING_MODE: 'heal' });
const resultDirectory = 'project-support/self-healing/benchmark/results';
const ledger = '.tmp/self-healing-benchmark-budget';

function reserveCall() {
  mkdirSync(ledger, { recursive: true });
  for (let slot = 1; slot <= limit; slot++) {
    try {
      closeSync(openSync(join(ledger, String(slot)), 'wx'));
      return slot;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  throw new Error('Shared benchmark budget of 70 calls is exhausted.');
}

function recordError(error: unknown) {
  if (!(error instanceof HealingError)) throw error;
  return error.code;
}

async function assess(page: Page, scenario: typeof scenarios[number], repeat: number) {
  await page.setContent(scenario.html);
  const request = { testId: scenario.id, ...scenario.request };
  const base = page.locator(request.originalLocator);
  const origin = await base.elementHandle({ timeout: 2000 });
  if (!origin || await base.count() !== 1) throw new Error('Invalid fixture baseline: ' + scenario.id);
  const before = await extractCandidates(page, request);
  const originalId = await origin.getAttribute('data-self-heal-candidate');
  const original = before.candidates.find(candidate => candidate.id === originalId);
  await clearCandidateMarkers(page, before);
  if (!original) throw new Error('Original fingerprint was unavailable: ' + scenario.id);
  const { id: _, ...fingerprint } = original;
  const truth = await mutate(page, origin, scenario);

  const started = performance.now();
  const count = await base.count();
  const aMs = performance.now() - started;
  if (count !== 0) throw new Error('Fixture failed to invalidate locator: ' + scenario.id);
  const extraction = await extractCandidates(page, request);
  const commonMs = performance.now() - started;

  let timer = performance.now();
  const bId = ruleDecision(request, fingerprint, extraction.candidates);
  const bMs = commonMs + performance.now() - timer;
  let slot: number | null = null;
  let transport: string | null = null;
  let reportedTokens: number | null = null;
  const llm = config ? new OpenAiCompatibleLlmClient({
    baseUrl: config.baseUrl!, model: config.model!, apiKey: config.apiKey!, timeoutMs: config.timeoutMs,
  }, async (url, options) => {
    try {
      const response = await fetch(url, options);
      if (!response.ok) transport = 'HTTP_' + response.status;
      try {
        const data = await response.clone().json();
        if (Number.isSafeInteger(data?.usage?.total_tokens) && data.usage.total_tokens >= 0) {
          reportedTokens = data.usage.total_tokens;
        }
      } catch { /* The normal client records invalid JSON. */ }
      return response;
    } catch (error) {
      transport = 'NETWORK';
      throw error;
    }
  }) : new FakeLlmClient(({ candidates }) => ({
    candidateId: candidates[0]?.id ?? null, confidence: 0.9, reason: 'Fixture check only',
  }));
  let decision: Awaited<ReturnType<typeof llm.decide>> | null = null;
  let llmError: string | null = null;
  if (!fake) slot = reserveCall();
  timer = performance.now();
  try {
    const input = { intent: request.intent, action: request.action, fingerprint, candidates: extraction.candidates };
    decision = await llm.decide(input);
  } catch (error) {
    llmError = recordError(error);
  }
  const llmMs = performance.now() - timer;
  const cId = decision?.candidateId ?? null;
  let dId: string | null = null;
  let dError: string | null = llmError;
  timer = performance.now();
  if (decision) {
    try {
      dId = (await validateHealingDecision(page, request, extraction, decision, threshold)).candidate.id;
    } catch (error) {
      dError = recordError(error);
    }
  }
  const dMs = commonMs + llmMs + performance.now() - timer;

  const targetMissing = scenario.mutation === 'delete';
  const outcomes = [];
  const selectedIds = [null, bId, cId, dId];
  const times = [aMs, bMs, commonMs + llmMs, dMs];
  const errors = ['LOCATOR_MISSING', null, llmError, dError];
  for (const [index, arm] of arms.entries()) {
    const id = selectedIds[index];
    const error = errors[index];
    const selected = id ? page.locator('[data-self-heal-candidate=' + JSON.stringify(id) + ']') : null;
    const correct = selected ? await selected.evaluate((node, target) => node === target, truth) : false;
    let observed: string | null = null;
    if (selected && request.action === 'click') {
      await page.evaluate(() => {
        document.addEventListener('click', event => {
          event.preventDefault();
          document.body.dataset.benchmarkNavigation = (event.target as Element).closest('a')?.getAttribute('href') ?? '';
        }, { capture: true, once: true });
      });
      await selected.click({ timeout: 2000 });
      observed = await page.locator('body').getAttribute('data-benchmark-navigation');
    } else if (selected) {
      observed = (await selected.innerText()).trim();
    }
    const assertionPassed = selected !== null && observed === scenario.result;
    outcomes.push({
      arm, selected: id === null ? null : extraction.candidates.findIndex(candidate => candidate.id === id) + 1,
      outcome: selected ? correct ? 'correct' : 'wrong'
        : index >= 2 && llmError ? 'error' : targetMissing ? 'correct_refusal' : 'extra_refusal',
      assertionPassed, falsePass: selected !== null && !correct && assertionPassed,
      businessFail: Boolean(scenario.wrongPrice && correct && !assertionPassed),
      error, ms: times[index],
    });
  }
  await clearCandidateMarkers(page, extraction);
  await truth.dispose();
  await origin.dispose();
  return { phase, scenario: scenario.id, repeat, slot, model: config?.model ?? null,
    tokens: decision?.tokens ?? reportedTokens, timeoutMs: config?.timeoutMs ?? null, llmError,
    transport: llmError === 'LLM_TIMEOUT' ? null : transport,
    response: decision ? { selection: cId ? selectedIds[2] && extraction.candidates.findIndex(candidate => candidate.id === cId) + 1 : null,
      confidence: decision.confidence } : null,
    outcomes };
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const output = join(resultDirectory, phase + '.jsonl');
  if (!fake) {
    mkdirSync(resultDirectory, { recursive: true });
    closeSync(openSync(output, 'wx'));
  }
  const first = new Map();
  const cases = phase === 'pilot' ? [scenarios[0], scenarios[7]] : scenarios;
  const repeats = phase === 'measure' ? 5 : phase === 'pilot' ? 1 : 2;
  for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const scenario of cases) {
      const row = await assess(page, scenario, repeat);
      if (!fake) appendFileSync(output, JSON.stringify(row) + '\n');
      const deterministic = JSON.stringify(row.outcomes.slice(0, 2).map(({ ms, ...outcome }) => outcome));
      if (first.has(scenario.id) && first.get(scenario.id) !== deterministic) {
        throw new Error('A or B changed on identical fixtures: ' + scenario.id);
      }
      first.set(scenario.id, deterministic);
      console.log(phase, scenario.id, repeat, row.slot ?? '-', row.llmError ?? 'OK');
    }
  }
} finally {
  await browser.close();
}
