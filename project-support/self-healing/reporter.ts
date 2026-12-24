import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import type { HealingReportRecord } from './types.ts';
import { HealingError } from './errors.ts';

const fields = ['testId', 'status', 'mutation', 'originalLocator', 'candidateId', 'confidence', 'reason', 'suggestedLocator', 'model', 'timings', 'validation', 'businessAssertion', 'errorCode', 'accepted', 'refusalExpected', 'refused', 'tokens'];
export class JsonHealingReporter {
  private readonly root: string;
  constructor(root: string) { this.root = resolve(root); }
  async record(record: HealingReportRecord): Promise<void> {
    const safe: Record<string, unknown> = {};
    for (const field of fields) {
      const value = record[field];
      if (typeof value === 'string') safe[field] = value.slice(0, 120).replace(/(?:bearer\s+\S+|(?:api[_-]?key|token|password|cookie|authorization)\s*[:=]\s*\S+)/gi, '[redacted]');
      else if (typeof value === 'number' && Number.isFinite(value)) safe[field] = value;
      else if (typeof value === 'boolean') safe[field] = value;
      else if (field === 'timings' && value && typeof value === 'object' && !Array.isArray(value)) {
        safe[field] = Object.fromEntries(Object.entries(value).filter(([key, item]) => ['originalLookupMs', 'extractionMs', 'llmMs', 'validationMs', 'totalMs'].includes(key) && typeof item === 'number' && Number.isFinite(item)));
      }
    }
    const name = record.testId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || 'test';
    try { await mkdir(this.root, { recursive: true }); await writeFile(join(this.root, `${name}-${randomUUID()}.json`), JSON.stringify(safe, null, 2), { flag: 'wx' }); }
    catch { throw new HealingError('REPORT_WRITE_ERROR', 'Unable to write healing report'); }
  }
}
