import type { Locator } from '@playwright/test';
import type { HealingOutcome, HealingReportRecord } from './types.ts';
import { HealingError } from './errors.ts';

export async function runHealingAssertion(options: { testId: string; originalLocator?: string; outcome: HealingOutcome; mutation?: string; model?: string; reporter: { record(record: HealingReportRecord): Promise<void> }; assertion(locator: Locator): Promise<void> }): Promise<void> {
  const { outcome } = options;
  let failure: unknown;
  try { await options.assertion(outcome.locator); } catch (error) { failure = error; }
  try {
    await options.reporter.record({ testId: options.testId, originalLocator: options.originalLocator, mutation: options.mutation, model: options.model, status: failure ? 'BUSINESS_FAIL' : outcome.status, businessAssertion: failure ? 'FAIL' : 'PASS', validation: outcome.status === 'HEALED' ? 'PASS' : 'NOT_NEEDED', candidateId: outcome.decision?.candidateId, confidence: outcome.decision?.confidence, reason: outcome.decision?.reason, suggestedLocator: outcome.decision?.suggestedLocator, tokens: outcome.decision?.tokens, timings: outcome.timings });
  } catch {
    const reportError = new HealingError('REPORT_WRITE_ERROR', 'Unable to write healing report');
    if (failure instanceof Error) Object.assign(failure, { reportError });
    else if (!failure) failure = reportError;
  }
  try { await outcome.release(); } catch (error) { if (!failure) failure = error; }
  if (failure) throw failure;
}
