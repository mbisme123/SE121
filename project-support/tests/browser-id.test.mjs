import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserUuid } from '../../lib/browser-id.ts';

test('checkout creates a UUID v4 when randomUUID is unavailable on an HTTP LAN page', () => {
  const source={getRandomValues(target){target.set([0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15]);return target;}};
  assert.equal(createBrowserUuid(source),'00010203-0405-4607-8809-0a0b0c0d0e0f');
});

test('checkout uses the browser randomUUID implementation when available', () => {
  assert.equal(createBrowserUuid({randomUUID:()=> '11111111-1111-4111-8111-111111111111',getRandomValues(){throw new Error('unused');}}),'11111111-1111-4111-8111-111111111111');
});
