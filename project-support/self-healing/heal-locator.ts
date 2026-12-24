import type { Page } from '@playwright/test';
import type { HealingDecision, HealingOutcome, HealingRequest, HealingReportRecord, LlmClient } from './types.ts';
import { HealingError } from './errors.ts';
import { clearCandidateMarkers, extractCandidates } from './candidate-extractor.ts';
import { validateHealingDecision } from './locator-validator.ts';

export async function healLocator(page: Page, request: HealingRequest, options: { mode: 'off' | 'observe' | 'heal'; llm?: LlmClient; threshold?: number; reporter?: { record(record: HealingReportRecord): Promise<void> } }): Promise<HealingOutcome> {
  const started = performance.now();
  const timings = { originalLookupMs: 0, extractionMs: 0, llmMs: 0, validationMs: 0, totalMs: 0 };
  const original = page.locator(request.originalLocator);
  const originalOk = await original.count() === 1 && await original.isVisible();
  timings.originalLookupMs = performance.now() - started;
  if (originalOk) { timings.totalMs = performance.now() - started; return { status: 'PASS', locator: original, timings, release: async () => {} }; }
  if (options.mode === 'off' || !options.llm) throw new HealingError('LOCATOR_MISSING', 'Original locator was not uniquely visible');
  const extractionStarted = performance.now();
  const extraction = await extractCandidates(page, request);
  timings.extractionMs = performance.now() - extractionStarted;
  let decision: HealingDecision | undefined;
  let reported = false;
  try {
    if (!extraction.candidates.length) throw new HealingError('NO_CANDIDATES', 'No visible candidates');
    const llmStarted = performance.now();
    decision = await options.llm.decide({ intent: request.intent, action: request.action, candidates: extraction.candidates });
    timings.llmMs = performance.now() - llmStarted;
    const validationStarted = performance.now();
    const validated = await validateHealingDecision(page, request, extraction, decision, options.threshold ?? 0.8);
    timings.validationMs = performance.now() - validationStarted;
    if (options.mode === 'observe') {
      timings.totalMs = performance.now() - started;
      const error = new HealingError('LOCATOR_MISSING', 'Observe mode does not apply decisions');
      try {
        await options.reporter?.record({ testId: request.testId, status: 'FAIL', errorCode: error.code, candidateId: decision.candidateId, confidence: decision.confidence, validation: 'PASS', timings });
      } catch { error.reportError = new HealingError('REPORT_WRITE_ERROR', 'Unable to write healing report'); }
      reported = true;
      throw error;
    }
    timings.totalMs = performance.now() - started;
    return { status: 'HEALED', locator: validated.locator, decision, timings, release: () => clearCandidateMarkers(page, extraction) };
  } catch (error) {
    timings.totalMs = performance.now() - started;
    if (!reported && error instanceof HealingError && options.reporter) {
      const rejected = ['CANDIDATE_NOT_FOUND', 'CANDIDATE_NOT_UNIQUE', 'CANDIDATE_HIDDEN', 'ACTION_MISMATCH', 'EXPECTED_TEXT_MISMATCH', 'EXPECTED_TAG_MISMATCH', 'EXPECTED_ROLE_MISMATCH', 'SCOPE_MISMATCH', 'LOW_CONFIDENCE', 'FALSE_HEALING'].includes(error.code);
      try { await options.reporter.record({ testId: request.testId, status: rejected ? 'FALSE_HEALING' : 'FAIL', errorCode: error.code, candidateId: decision?.candidateId, confidence: decision?.confidence, refused: error.code === 'LLM_REFUSED', refusalExpected: request.refusalExpected, timings }); }
      catch { error.reportError = new HealingError('REPORT_WRITE_ERROR', 'Unable to write healing report'); }
    }
    try { await clearCandidateMarkers(page, extraction); } catch { /* Preserve the original failure. */ }
    throw error;
  }
}
