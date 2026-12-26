import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readdir, readFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonHealingReporter } from '../self-healing/reporter.ts';

test('records attempts separately and omits sensitive fields', async () => {
  const root = await mkdtemp(join(tmpdir(), 'self-heal-'));
  try {
    const reporter = new JsonHealingReporter(root);
    await reporter.record({ testId: '../case', status: 'FAIL', token: 'secret', cookie: 'private', decision: { reason: 'match' }, refusalExpected: true, refused: true, tokens: 22 });
    await reporter.record({ testId: '../case', status: 'PASS' });
    const files = await readdir(root);
    assert.equal(files.length, 2);
    const records = await Promise.all(files.map(file => readFile(join(root, file), 'utf8')));
    assert.ok(!records.join('').includes('secret'));
    assert.ok(!records.join('').includes('private'));
    const failure = records.map(JSON.parse).find(record => record.status === 'FAIL');
    assert.equal(failure.refusalExpected, true);
    assert.equal(failure.refused, true);
    assert.equal(failure.tokens, 22);
  } finally { for (const file of await readdir(root)) await unlink(join(root, file)); await rmdir(root); }
});
