import type { CandidateElement, HealingRequest } from '../types.ts';

export type Fingerprint = Omit<CandidateElement, 'id'>;
export const minimumScore = 0.65;
export const minimumMargin = 0.10;

function similarity(a: string[], b: string[]) {
  const left = new Set(a.filter(Boolean));
  const right = new Set(b.filter(Boolean));
  const total = new Set([...left, ...right]).size;
  return total ? [...left].filter(value => right.has(value)).length / total : 0;
}

function tokens(text: string) {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u);
}

export function ruleDecision(request: HealingRequest, original: Fingerprint, candidates: CandidateElement[]) {
  const attributes = (candidate: Fingerprint) =>
    Object.entries(candidate.attributes).flatMap(([key, value]) => key === 'class'
      ? value.split(/\s+/).map(part => 'class=' + part) : [key + '=' + value]);
  const ranked = candidates
    .filter(candidate => request.action !== 'click' ||
      ['a', 'button', 'input', 'select', 'textarea'].includes(candidate.tag) ||
      ['link', 'button'].includes(candidate.role))
    .map(candidate => ({
      id: candidate.id,
      score: 0.35 * similarity(tokens(original.text), tokens(candidate.text)) +
        0.15 * Number(original.tag === candidate.tag) +
        0.10 * Number((original.role || original.tag) === (candidate.role || candidate.tag)) +
        0.15 * similarity(attributes(original), attributes(candidate)) +
        0.25 * similarity(original.ancestors, candidate.ancestors),
    }))
    .sort((left, right) => right.score - left.score);
  const [first, second] = ranked;
  if (!first || first.score < minimumScore ||
    (second && first.score - second.score < minimumMargin - 1e-9)) return null;
  return first.id;
}
