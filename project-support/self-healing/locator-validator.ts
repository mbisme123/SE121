import type { Page } from '@playwright/test';
import type { CandidateExtraction, HealingDecision, HealingRequest, ValidatedCandidate } from './types.ts';
import { HealingError } from './errors.ts';

export async function validateHealingDecision(page: Page, request: HealingRequest, extraction: CandidateExtraction, decision: HealingDecision, threshold: number): Promise<ValidatedCandidate> {
  if (decision.candidateId === null) throw new HealingError('LLM_REFUSED', 'LLM declined to select a candidate');
  const candidate = extraction.candidates.find(item => item.id === decision.candidateId);
  if (!candidate) throw new HealingError('CANDIDATE_NOT_FOUND', 'Candidate was not supplied');
  if (!Number.isFinite(decision.confidence) || decision.confidence < threshold || decision.confidence > 1) throw new HealingError('LOW_CONFIDENCE', 'Candidate confidence is too low');
  const selected = page.locator(`[data-self-heal-candidate=${JSON.stringify(candidate.id)}]`);
  const count = await selected.count();
  if (!count) throw new HealingError('CANDIDATE_NOT_FOUND', 'Candidate no longer exists');
  if (count !== 1) throw new HealingError('CANDIDATE_NOT_UNIQUE', 'Candidate marker is not unique');
  if (!await selected.isVisible()) throw new HealingError('CANDIDATE_HIDDEN', 'Candidate is hidden');
  const current = await selected.evaluate(element => ({ tag: element.tagName.toLowerCase(), role: element.getAttribute('role') ?? '', editable: element.getAttribute('contenteditable') }));
  if (request.action === 'click' && !['a', 'button', 'input', 'select', 'textarea'].includes(current.tag) && !['button', 'link'].includes(current.role)) throw new HealingError('ACTION_MISMATCH', 'Candidate cannot be clicked');
  if (request.action === 'fill' && !['input', 'textarea'].includes(current.tag) && current.editable !== 'true') throw new HealingError('ACTION_MISMATCH', 'Candidate cannot be filled');
  if (request.expectedTag && current.tag !== request.expectedTag.toLowerCase()) throw new HealingError('EXPECTED_TAG_MISMATCH', 'Candidate tag differs');
  if (request.expectedRole && await selected.and(page.getByRole(request.expectedRole as Parameters<Page['getByRole']>[0])).count() !== 1) throw new HealingError('EXPECTED_ROLE_MISMATCH', 'Candidate role differs');
  if (request.expectedText) {
    const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
    const actual = normalize(await selected.innerText());
    const expected = normalize(request.expectedText);
    if (request.textMatch === 'exact' ? actual !== expected : !actual.includes(expected)) throw new HealingError('EXPECTED_TEXT_MISMATCH', 'Candidate text differs');
  }
  if (request.scopeLocator && !await selected.evaluate((element, scope) => Boolean(element.closest(scope)), request.scopeLocator)) throw new HealingError('SCOPE_MISMATCH', 'Candidate is outside scope');
  return { locator: selected, candidate };
}
