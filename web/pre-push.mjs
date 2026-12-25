// Run by .githooks/pre-push. Git writes a line per ref being pushed: local ref, local commit, remote ref, remote commit.
import { spawnSync } from 'node:child_process';
import { build, checkout, otherModels, otherPackages } from './commit-build.mjs';

let input = ''; for await (const d of process.stdin) input += d;
const [, commit, , live] = input.split('\n').map((l) => l.split(' ')).find((l) => l[2] === 'refs/heads/main') ?? [];
const none = (id) => /^0+$/.test(id);
// a live commit this clone has never seen makes git fail, which counts as changed
if (commit && !none(commit) && (none(live) || spawnSync('git', ['diff', '--quiet', live, commit, '--', ':/web']).status)) {
  console.error('pre-push: this goes live, building it first…');
  try {
    const { web } = checkout(commit), packages = otherPackages(web), other = otherModels(web);
    if (packages.length) throw new Error(`The commit needs other packages than the ones installed here (${packages.slice(0, 5).join(', ')}${packages.length > 5 ? ', …' : ''}). Run "npm install" in web/, and commit package.json and package-lock.json if they changed.`);
    if (other.length) throw new Error(`These models are not the ones models.json describes: ${other.join(', ')}. The site would show different ones than you see here.\nIf you rebuilt them, run "npm run models:pack" in web/, upload assets/upload to the bucket and commit models.json. If they are missing or out of date, delete them and run "npm run models".`);
    await build(web); console.error('pre-push: the build is fine.');
  } catch (e) { console.error(`\npre-push: ${e.message}\n\nNothing was pushed.`); process.exit(1); }
}
