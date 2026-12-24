import type { Locator } from '@playwright/test';

export type HealingAction = 'locate' | 'click' | 'fill';
export type HealingStatus = 'PASS' | 'HEALED' | 'FAIL' | 'FALSE_HEALING' | 'BUSINESS_FAIL';
export type HealingErrorCode = 'LOCATOR_MISSING' | 'NO_CANDIDATES' | 'LLM_REFUSED' | 'LLM_TIMEOUT' | 'LLM_HTTP_ERROR' | 'LLM_INVALID_RESPONSE' | 'CANDIDATE_NOT_FOUND' | 'CANDIDATE_NOT_UNIQUE' | 'CANDIDATE_HIDDEN' | 'ACTION_MISMATCH' | 'EXPECTED_TEXT_MISMATCH' | 'EXPECTED_TAG_MISMATCH' | 'EXPECTED_ROLE_MISMATCH' | 'SCOPE_MISMATCH' | 'LOW_CONFIDENCE' | 'FALSE_HEALING' | 'REPORT_WRITE_ERROR';
export type HealingRequest = { testId: string; intent: string; action: HealingAction; originalLocator: string; expectedText?: string; textMatch?: 'exact' | 'contains'; expectedTag?: string; expectedRole?: string; scopeLocator?: string; refusalExpected?: boolean };
export type CandidateElement = { id: string; tag: string; text: string; role: string; label: string; attributes: Record<string, string>; ancestors: string[] };
export type CandidateExtraction = { candidates: CandidateElement[]; scopeFallback: boolean; markerIds: string[] };
export type HealingDecision = { candidateId: string | null; confidence: number; reason: string; suggestedLocator?: string; tokens?: number };
export type ValidatedCandidate = { locator: Locator; candidate: CandidateElement };
export type HealingOutcome = { status: 'PASS' | 'HEALED'; locator: Locator; decision?: HealingDecision; timings: Record<string, number>; release: () => Promise<void> };
export type HealingReportRecord = { testId: string; status: HealingStatus; [key: string]: unknown };
export interface LlmClient { decide(request: { intent: string; action: HealingAction; candidates: CandidateElement[] }): Promise<HealingDecision> }
export type SelfHealingConfig = { mode: 'off' | 'observe' | 'heal'; confidence: number; timeoutMs: number; baseUrl?: string; model?: string; apiKey?: string };
