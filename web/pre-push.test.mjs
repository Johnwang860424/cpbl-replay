// What the push hook lets through and what it stops, with real pushes to a remote on this disk.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { LOCK, RUN, clone, env, finish, otherThree, run, typeError } from './throwaway.mjs';

after(finish);
const comment = (s) => `${s}\n// a harmless change\n`, MAIN = 'web/src/main.ts', MODEL = 'web/public/models/light.webp';

/** Name, what is done before pushing, what is pushed, whether the hook builds. */
const passes = [
  ['only documents changed', async (c) => { c.edit('README.md', comment); await c.commit(); }, 'main', false],
  ['another branch', async (c) => { c.edit(RUN, typeError); await c.commit(); }, 'HEAD:refs/heads/other', false],
  ['main is deleted', async () => {}, ':main', false],
  ['a good change', async (c) => { c.edit(RUN, comment); await c.commit(); }, 'main', true],
  ['a good change beside unfinished work', async (c) => { c.edit(RUN, comment); await c.commit(); c.edit('web/src/play.ts', typeError); await c.git('add', '-A'); c.edit(MAIN, typeError); c.write('web/src/new.ts', 'broken('); }, 'main', true],
];
/** Name, what is done before pushing, what the hook has to say. */
const stops = [
  ['a type error', async (c) => { c.edit(RUN, typeError); await c.commit(); }, /src\/run\.ts\(\d+,\d+\): error TS2322/],
  ['something that cannot be bundled', async (c) => { c.edit(MAIN, (s) => `${s}\nimport './nowhere.css';\n`); await c.commit(); }, /The build failed[^]*nowhere\.css/],
  ['an imported file that was not committed', async (c) => { c.edit(MAIN, (s) => `${s}\nimport { forgotten } from './forgotten'; console.log(forgotten);\n`); await c.commit(); c.write('web/src/forgotten.ts', 'export const forgotten = 1;\n'); }, /TS2307: Cannot find module '\.\/forgotten'/],
  ['a model that differs', async (c) => { c.edit(RUN, comment); await c.commit(); c.write(MODEL, 'x'); }, /models[^]*light\.webp[^]*models:pack/],
  ['a model that is missing', async (c) => { c.edit(RUN, comment); await c.commit(); c.remove(MODEL); }, /models[^]*light\.webp[^]*models:pack/],
  ['a model that is not listed', async (c) => { c.edit(RUN, comment); await c.commit(); c.write('web/public/models/new.glb', 'x'); }, /models[^]*new\.glb[^]*models:pack/],
  ['a lock file with other packages', async (c) => { c.edit(LOCK, otherThree); await c.commit(); }, /other packages[^]*three[^]*npm install/],
  ['a package.json without its lock file', async (c) => { c.edit('web/package.json', (s) => s.replace(/"three": "[^"]+"/, '"three": "^0.0.1"')); await c.commit(); }, /other packages[^]*three[^]*npm install/],
];

/** Puts one short test in the place of all of them, or the hook's tests would run themselves again, and commits that: a change to what the tests cover. */
const standIn = async (c, body, imports = '') => { for (const f of readdirSync(c.web).filter((n) => n.endsWith('.test.mjs'))) c.remove(`web/${f}`); c.write(SHORT, `import { test } from 'node:test'; ${imports}test('the stand-in', () => { ${body} });\n`); await c.commit(); };
const SHORT = 'web/short.test.mjs';
/** Pushes main, which the hook has to stop for this reason, and nothing may have changed. */
const stopped = async (c, says) => {
  const was = await c.state(), live = await c.main(), r = await c.push('main');
  assert.notEqual(r.code, 0, r.said); assert.match(r.said, says); assert.match(r.said, /Nothing was pushed/); assert.equal(await c.main(), live); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
};

describe('the push hook', { concurrency: 5 }, () => {
  for (const [name, prepare, what, builds] of passes) test(`lets through: ${name}`, async () => {
    const c = await clone(); await prepare(c); const was = await c.state(), r = await c.push(what);
    assert.equal(r.code, 0, r.said); assert.equal(/building it first/.test(r.said), builds, r.said); assert.doesNotMatch(r.said, /running the tests/); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
    if (what === 'main') assert.equal(await c.main(), await c.git('rev-parse', 'HEAD')); if (what === ':main') assert.equal(await c.main(), '');
  });
  for (const [name, prepare, says] of stops) test(`stops: ${name}`, async () => {
    const c = await clone(); await prepare(c); await stopped(c, says);
  });
  test('runs the tests when what they cover changed, in web/ or not', async () => {
    const c = await clone(); await standIn(c, ''); let was = await c.state(), r = await c.push('main'); assert.equal(r.code, 0, r.said); assert.match(r.said, /building it first[^]*running the tests[^]*the tests are fine/); assert.equal(await c.state(), was);
    c.edit('.gitignore', (s) => `${s}\n# more\n`); await c.commit(); was = await c.state(); r = await c.push('main'); assert.equal(r.code, 0, r.said); assert.doesNotMatch(r.said, /building it first/); assert.match(r.said, /the tests are fine/);
    assert.equal(await c.main(), await c.git('rev-parse', 'HEAD')); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  /** Name, what the short test does, what is done after the commit, what the hook has to say. */
  const untested = [
    ['a test that fails', "throw new Error('as it should')", () => {}, /The tests failed[^]*as it should/],
    ['a covered file changed since the commit', '', (c) => c.edit(SHORT, comment), /not as in the commit[^]*web\/short\.test\.mjs/],
    ['a covered file that was not committed', '', (c) => c.write('web/forgotten.mjs', ''), /not as in the commit[^]*web\/forgotten\.mjs/],
  ];
  for (const [name, body, then, says] of untested) test(`stops: ${name}`, async () => {
    const c = await clone(); await standIn(c, body); then(c); await stopped(c, says);
  });
  for (const stop of [0, 300, 700]) test(`leaves nothing behind when interrupted from ${stop} ms on`, async () => {
    const c = await clone(), live = await c.main(); c.edit(RUN, comment); await c.commit(); const was = await c.state();
    const r = await c.script('pre-push.mjs', [], { stop, input: `refs/heads/main ${await c.git('rev-parse', 'HEAD')} refs/heads/main ${live}\n` });
    assert.equal(r.code, 1, r.said); assert.match(r.said, /^pre-push: this goes live, building it first…\s*$/); assert.equal(await c.state(), was); assert.deepEqual(c.left(), []);
  });
  test('waits for the tests when interrupted while nothing is built', async () => {
    const c = await clone(), over = join(dirname(c.temp), 'over').replaceAll('\\', '/'); await standIn(c, `return new Promise((r) => setTimeout(r, 2000)).then(() => writeFileSync('${over}', ''));`, "import { writeFileSync } from 'node:fs'; "); c.edit('.gitignore', (s) => `${s}\n# more\n`); await c.commit();
    const r = await c.script('pre-push.mjs', [], { stop: 300, input: `refs/heads/main ${await c.git('rev-parse', 'HEAD')} refs/heads/main ${await c.git('rev-parse', 'HEAD~1')}\n` });
    assert.equal(r.code, 1, r.said); assert.match(r.said, /^pre-push: running the tests[^\n]*\s*$/); assert.ok(existsSync(over), 'it ended before the tests did');
  });
  test('is switched on by the prepare script, which does no harm without a repository or without git', async () => {
    const c = await clone(), script = JSON.parse(readFileSync(join(c.web, 'package.json'), 'utf8')).scripts.prepare, nowhere = join(dirname(c.temp), 'no-repository'), gitless = Object.fromEntries(Object.entries(env).filter(([k]) => !/^path$/i.test(k))); mkdirSync(nowhere);
    await c.git('config', '--unset', 'core.hooksPath'); assert.equal((await run(script, [], { cwd: c.web, shell: true })).code, 0); assert.equal(await c.git('config', 'core.hooksPath'), '.githooks');
    assert.equal((await run(script, [], { cwd: nowhere, shell: true })).code, 0); assert.equal((await run(script, [], { cwd: c.web, shell: true, env: { ...gitless, PATH: nowhere } })).code, 0);
  });
});
