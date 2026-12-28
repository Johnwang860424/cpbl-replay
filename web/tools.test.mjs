// Whether every file of tools/ can be read as what it has to be: one function, to be pasted into a page or run by the page of `npm run compare`. What they find is for the browser.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const DIR = new URL('../tools/', import.meta.url);
for (const name of readdirSync(DIR).filter((f) => f.endsWith('.js'))) test(`tools/${name} is one function`, () => assert.equal(typeof vm.runInNewContext(`(${readFileSync(new URL(name, DIR), 'utf8')}\n)`, {}, { filename: `tools/${name}` }), 'function'));
