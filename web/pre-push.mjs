// Run by .githooks/pre-push. Git writes a line per ref being pushed: local ref, local commit, remote ref, remote commit.
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build, checkout, firstFew, otherModels, otherPackages, runTests } from './commit-build.mjs';

let input = ''; for await (const d of process.stdin) input += d;
const [, commit, , live] = input.split('\n').map((l) => l.split(' ')).find((l) => l[2] === 'refs/heads/main') ?? [];
const none = (id) => /^0+$/.test(id), HERE = fileURLToPath(new URL('./', import.meta.url));
/** What `npm test` covers, apart from the site's own src/ and public/, which it only builds: a push that changes any of it has to pass the tests. */
const TESTED = [':/.githooks', ':/.gitignore', ':(top,glob)web/*.mjs', ':/web/compare.html', ':/web/package.json', ':/web/package-lock.json', ':/web/models.json', ':/web/index.html', ':/web/vite.config.ts', ':/web/tsconfig.json', ':/tools/compare.js', ':/tools/layout.js'];
/** Whether the push changes any of these. A live commit this clone has never seen makes git fail, which counts as changed. */
const changes = (...paths) => none(live) || spawnSync('git', ['diff', '--quiet', live, commit, '--', ...paths]).status !== 0;
const list = (...args) => execFileSync('git', [...args, '--', ...TESTED], { encoding: 'utf8' }).split('\n').filter(Boolean);
const goes = commit && !none(commit), builds = goes && changes(':/web'), tests = goes && changes(...TESTED);
if (builds || tests) try {
  if (tests) { // they run in the working folder, so that has to be what is pushed
    const other = [...list('diff', '--name-only', commit), ...list('ls-files', '--others', '--exclude-standard', '--full-name')];
    if (other.length) throw new Error(`The push has to pass the tests, but what they cover is not as in the commit here: ${firstFew(other)}. Commit it or put it aside, and push with that commit checked out.`);
  }
  if (builds) {
    console.error('pre-push: this goes live, building it first…');
    const { web } = checkout(commit), packages = otherPackages(web), other = otherModels(web);
    if (packages.length) throw new Error(`The commit needs other packages than the ones installed here (${firstFew(packages)}). Run "npm install" in web/, and commit package.json and package-lock.json if they changed.`);
    if (other.length) throw new Error(`These models are not the ones models.json describes: ${other.join(', ')}. The site would show different ones than you see here.\nIf you rebuilt them, run "npm run models:pack" in web/, upload assets/upload to the bucket and commit models.json. If they are missing or out of date, delete them and run "npm run models".`);
    await build(web); console.error('pre-push: the build is fine.');
  }
  if (tests) { console.error('pre-push: running the tests, as what they cover has changed…'); await runTests(HERE); console.error('pre-push: the tests are fine.'); }
} catch (e) { console.error(`\npre-push: ${e.message}\n\nNothing was pushed.`); process.exit(1); }
