// That the clean-up after the other tests reports what they left behind. In a file of its own, as it clears away every clone of its process.
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { clone, finish } from './throwaway.mjs';

test('finish reports what was left behind, and removes everything all the same', async () => {
  const { temp } = await clone(), left = join(temp, 'left'); writeFileSync(left, '');
  await assert.rejects(finish(), (e) => e.message === `left behind: ${left}`); assert.equal(existsSync(dirname(dirname(temp))), false);
});
