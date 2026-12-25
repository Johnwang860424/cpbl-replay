// What the push hook lets through and what it stops, with real pushes to a remote on this disk.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { clone, env, finish, run } from './throwaway.mjs';

after(finish);
const comment = (s) => `${s}\n// a harmless change\n`, wrong = (s) => `${s}\nexport const wrong: number = 'text';\n`, RUN = 'web/src/run.ts', MAIN = 'web/src/main.ts', LOCK = 'web/package-lock.json', MODEL = 'web/public/models/light.webp';
const other = (s) => { const j = JSON.parse(s); j.packages['node_modules/three'].version = '0.0.1'; return JSON.stringify(j, null, 2); };

/** Name, what is done before pushing, what is pushed, whether the hook builds. */
const passes = [
  ['only documents changed', async (c) => { c.edit('README.md', comment); await c.commit(); }, 'main', false],
  ['another branch', async (c) => { c.edit(RUN, wrong); await c.commit(); }, 'HEAD:refs/heads/other', false],
  ['main is deleted', async () => {}, ':main', false],
  ['a good change', async (c) => { c.edit(RUN, comment); await c.commit(); }, 'main', true],
  ['a good change beside unfinished work', async (c) => { c.edit(RUN, comment); await c.commit(); c.edit('web/src/play.ts', wrong); await c.git('add', '-A'); c.edit(MAIN, wrong); c.write('web/src/new.ts', 'broken('); }, 'main', true],
];
/** Name, what is done before pushing, what the hook has to say. */
const stops = [
  ['a type error', async (c) => { c.edit(RUN, wrong); await c.commit(); }, /src\/run\.ts\(\d+,\d+\): error TS2322/],
  ['something that cannot be bundled', async (c) => { c.edit(MAIN, (s) => `${s}\nimport './nowhere.css';\n`); await c.commit(); }, /The build failed[^]*nowhere\.css/],
  ['an imported file that was not committed', async (c) => { c.edit(MAIN, (s) => `${s}\nimport { forgotten } from './forgotten'; console.log(forgotten);\n`); await c.commit(); c.write('web/src/forgotten.ts', 'export const forgotten = 1;\n'); }, /TS2307: Cannot find module '\.\/forgotten'/],
  ['a model that differs', async (c) => { c.edit(RUN, comment); await c.commit(); c.write(MODEL, 'x'); }, /models[^]*light\.webp[^]*models:pack/],
  ['a model that is missing', async (c) => { c.edit(RUN, comment); await c.commit(); c.remove(MODEL); }, /models[^]*light\.webp[^]*models:pack/],
  ['a model that is not listed', async (c) => { c.edit(RUN, comment); await c.commit(); c.write('web/public/models/new.glb', 'x'); }, /models[^]*new\.glb[^]*models:pack/],
  ['a lock file with other packages', async (c) => { c.edit(LOCK, other); await c.commit(); }, /other packages[^]*three[^]*npm install/],
  ['a package.json without its lock file', async (c) => { c.edit('web/package.json', (s) => s.replace(/"three": "[^"]+"/, '"three": "^0.0.1"')); await c.commit(); }, /other packages[^]*three[^]*npm install/],
];

describe('the push hook', { concurrency: 5 }, () => {
  for (const [name, prepare, what, builds] of passes) test(`lets through: ${name}`, async () => {
    const c = await clone(); await prepare(c); const was = await c.state(), r = await c.push(what);
    assert.equal(r.code, 0, r.said); assert.equal(/building it first/.test(r.said), builds, r.said); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
    if (what === 'main') assert.equal(await c.main(), await c.git('rev-parse', 'HEAD')); if (what === ':main') assert.equal(await c.main(), '');
  });
  for (const [name, prepare, says] of stops) test(`stops: ${name}`, async () => {
    const c = await clone(); await prepare(c); const was = await c.state(), live = await c.main(), r = await c.push('main');
    assert.notEqual(r.code, 0, r.said); assert.match(r.said, says); assert.match(r.said, /Nothing was pushed/); assert.equal(await c.main(), live); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  for (const stop of [0, 300, 700]) test(`leaves nothing behind when interrupted from ${stop} ms on`, async () => {
    const c = await clone(), live = await c.main(); c.edit(RUN, comment); await c.commit(); const was = await c.state();
    const r = await c.script('pre-push.mjs', [], { stop, input: `refs/heads/main ${await c.git('rev-parse', 'HEAD')} refs/heads/main ${live}\n` });
    assert.equal(r.code, 1, r.said); assert.doesNotMatch(r.said, /the build is fine/); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  test('is switched on by the prepare script, which does no harm where there is no git repository', async () => {
    const c = await clone(), bare = join(dirname(c.temp), 'no-repository'), npm = (cwd) => run('npm run prepare', [], { cwd, env, shell: true }); mkdirSync(bare); writeFileSync(join(bare, 'package.json'), readFileSync(join(c.web, 'package.json')));
    await c.git('config', '--unset', 'core.hooksPath'); assert.equal((await npm(c.web)).code, 0); assert.equal(await c.git('config', 'core.hooksPath'), '.githooks'); assert.equal((await npm(bare)).code, 0);
  });
});
