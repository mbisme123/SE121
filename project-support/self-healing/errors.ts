import type { HealingErrorCode } from './types.ts';
export class HealingError extends Error {
  readonly code: HealingErrorCode;
  reportError?: HealingError;
  constructor(code: HealingErrorCode, message: string) { super(message); this.name = 'HealingError'; this.code = code; }
}
