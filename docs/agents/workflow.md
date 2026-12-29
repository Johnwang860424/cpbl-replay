# Workflow

How work goes from idea to the live site in this repo.

## Order of skills

`/grill-with-docs` → `/to-spec` → `/to-tickets` → `/implement` → `/retro`

- Work that fits in one session skips `/to-spec` and `/to-tickets`.
- Only the user can start these five. When the next step is one of them, tell the user what to type.
- `/ask-matt` covers every other situation.
- The skills are not in git. In a new clone or worktree, run `npx skills install` at the repo root to restore them from `skills-lock.json`.

## One ticket

Starts when the user types `/implement #<number>`. For any other request to change something, reply with the command to type next, and wait.

When `/to-tickets` is skipped, open the ticket at the end of `/grill-with-docs`, once the user confirms the summary.

1. Branch `issue-<number>` from `main`.
2. Build it, then run the checks below. A criterion covers old faults too: fix what it names even if `main` has it, or ask the user. Raise a checker's limit only with the reason in the ticket.
3. Run `/code-review`, one agent after the other. First the Standards agent, with `CODING_STANDARDS.md`: fix what it finds and commit. Next, comment on the ticket with every kind of difference `start('compare')` lists, its cause and the measured size. Then the Spec agent, a fresh one that did not write the change: have it check every acceptance criterion, in the browser too. Fix whatever breaks a criterion and have only the fix verified again; note other findings in the ticket. Last, have the Standards agent check every commit made since its review, and only those; run the checks and criteria its fixes touch again, and send those fixes back to it too, until no commit is unreviewed.
4. Once it passes, tick the criteria in the ticket and correct what the checks changed, merge to `main`, and push, each as a command of its own: a chain that is refused permission leaves all of it undone. Close the issue once the site is live (**Going live**) and every criterion is ticked. When a criterion waits for the user to try something, leave the issue open until they have answered, note the answer in the ticket, tick it, and only then close. No need to ask the user, except for the cases under **Ask first** and a failure whose cause does not count as found (**Checks**).

## Checks

| Changed | Run |
| --- | --- |
| Anything in `web/` | `npm run build` in `web/` (includes the type check), and watch the affected plays in the browser |
| Anything in `web/src/` | `npm run compare` in `web/`, then `start('compare')` in its page. Explain every kind of difference in the ticket: one that nobody can explain blocks the merge |
| Playing, the controls, changing quality, or a change that nobody may see | `npm run compare` in `web/`, then `start('controls')` in its page: `NOT CHECKED` has to say `none`; explain every difference in the ticket, as `main` against itself has none. For a change that nobody may see also run `start('compare')` a second time with `window.__quality = 'high'` |
| Anything a viewer can see in the 3D picture | `npm run compare` in `web/`, then `start('sheet')` in its page, at the moments that changed, for left- and right-handed batters: old and new side by side |
| The panels over the picture, or `web/src/style.css` | `npm run compare` in `web/`, then `start('layout')` in its page. If it lists `MISSING GAMES`, convert them (`README.md`), `await rebuild()` and run it again. Explain every difference in the ticket, and fix every overlap and spill that is only in the new version or larger there. For what it lists as `NOT CHECKED`, look at the changed panels at a phone and a desktop size |
| How anybody moves | `npm run compare` in `web/`, then `start('motion')` in its page. `NOT CHECKED` and `only in the new version` have to say `none`; explain every other difference it lists in the ticket |
| How the catcher moves | The row above, and `start('catching')` and `start('gear')` in the same page, read the same way |
| Anything in the list `TESTED` in `web/commit-build.mjs` | `npm test` in `web/` |
| `pipeline/convert.py` | Convert all games again; it validates every one and lists the plate appearances it cannot reconcile |
| Ball, fielding or running logic (`web/src/plan.ts`, `run.ts`, `diamond.ts`), or `convert.py` | `pipeline/check-plans.mjs` over the whole season |
| `blender/`, or what it reads from `web/src/` (`outline.ts`, `bat.json`) | Rebuild the affected models and look at them in the browser |

When a check fails or hangs, find the cause with `/diagnosing-bugs` before going on: that it passes when run again explains nothing. A cause counts as found once you can trigger the failure on purpose and it stops with the fix. For a failure that comes and goes, it has stopped after at least three times as many clean runs in a row as it took on average to fail once; if the fault has good and bad spells, the old version also has to fail in the same period. With anything less, write in the ticket what happened and how often (failed runs out of all runs), and ask the user whether to merge.

The commands are in `README.md`. In the page of `npm run compare`, `start()` only starts a check: run `curl -s http://127.0.0.1:4810/result` in the background, which ends with the check and prints its result (`README.md` says how to read it). A second `start()` loads the page again, which cuts off any browser call still running there: return right after it. After a change, `await rebuild()` there instead of starting the command again. Vite builds a folder only once at a time: let one build of `web/` finish before the next `rebuild()`, `npm run build` or `npm run compare`.

What `start()` takes besides `compare`, `layout` and `controls`: `motion`, `sheet`, how batters stand and swing (`batting`), how the catcher keeps his feet and gets to each pitch (`catching`), and who wears what and on which hand, how caps, helmets, masks and guards sit, what they read, which ear a helmet guards, what goes through it at bat and in a celebration, what goes through the catcher's mask, and where a caught ball sits (`gear`). `tools/` has more scripts to paste into the page, for how fielders, catcher and umpire come to rest (`settle.js`), blocked views, the scoreboard, the main board, its ribbon and the captions (`scoreboard.js`), drawing cost, holes in the ballpark (`holes.js`), and how it looks beside photos of the real one (`photo.js`). The top of each says what it checks.

## Going live

Pushing `main` deploys to the public site. There is no CI, so every check happens before the push.

A pre-push hook builds the commit being pushed whenever a push to `main` changes `web/`, and stops the push if the build fails, the installed packages differ from the lock file, or the local models differ from `models.json`. When the push changes what `npm test` covers, it also runs that in the working folder, and stops the push if a test fails or those files are not as in the commit. It lives in the checked-out branch, so push from `main`. It cannot see a missing file that the page only fetches when it runs (`web/public/`): check `git status` for those. When it stops you, fix the cause and push again; only the user may skip it with `--no-verify`. `npm install` in `web/` switches the hook on: check that `git config core.hooksPath` prints `.githooks`.

After the push, confirm that it is live, in this order:

1. Look at how the pushed commit deployed: `gh api "repos/{owner}/{repo}/commits/$(git rev-parse main)/check-runs" --jq '.check_runs[] | [.name, .status, .conclusion] | @tsv'`, until `Cloudflare Pages` says `completed` and `success`. The file name below cannot replace this: it stays the same when the site's code did not change. If the deployment failed, or there is no result ten minutes after the push, tell the user.
2. Then check that the live page (<https://baseball.johnwang.app>) names the same `assets/index-*.js` as `web/dist/index.html` after a build of `main`. If it still does not ten minutes after the deployment, tell the user.

When touch or the layout on phones changed, no check here has seen a real phone: once live, give the user one to three things to try on theirs, and note in the ticket what they find.

If models were rebuilt, the order matters, or the build fails:

1. Run `npm run models:pack` in `web/`.
2. Ask the user to upload `assets/upload/` to R2, and wait for them to confirm.
3. Push `main` with the new `models.json`.

Never commit model files, Mixamo files or the bucket's address (`MODELS_URL`).

## Ask first

- Making the repo public.
- Pushing rebuilt models, until the R2 upload is confirmed.
