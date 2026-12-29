// Run the play planner over every plate appearance the site can show and check it against the data.  node pipeline/check-plans.mjs <converted dir>
import { readFileSync, readdirSync } from 'node:fs';
const { clearance, wallAt } = await import('../web/src/outline.ts'), P = await import('../web/src/plan.ts'), D = await import('../web/src/diamond.ts'), R = await import('../web/src/run.ts'); const dir = process.argv[2];
const bad = {}, n = {}; const fail = (k, s) => { (bad[k] ??= []).push(s); }; let steps = 0, mid = 0, maxV = 0, late = 0, total = 0, reached = 0, sumReach = 0;
for (const f of readdirSync(dir)) {
  const g = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8'));
  for (const p of g.pas) {
    const id = `${g.id}#${p.i}`; if (!(p.result in P.HITS) && !(p.result in P.QUIET) && !(p.result in P.FIELDED) && !P.ranOut(p)) continue; total++; if (!P.playable(p)) { fail('not playable', id); continue; }
    const legs = P.legsOf(p), runs = p.score1[p.half] - p.score0[p.half], home = legs.filter((l) => l.to === 4 && !l.out).length;
    if (home !== runs) fail('runs differ', id);
    const ends = legs.filter((l) => l.to < 4 && !l.out).map((l) => l.to).sort((a, b) => b - a), want = P.basesOf(p.bases1); if (ends.join() !== want.join()) fail('bases differ', `${id} ${ends}|${want}`);
    for (let i = 1; i < legs.length; i++) if ((legs[i].to > legs[i - 1].to && !legs[i].out && !legs[i - 1].out) || (legs[i].to === legs[i - 1].to && legs[i].to < 4 && legs[i].from !== legs[i].to && !legs[i].out && !legs[i - 1].out)) fail('runners cross', id);
    for (const l of legs) if (l.to < l.from) fail('runs backwards', id);
    // pitch by pitch: everyone starts where he stopped, and nobody passes or joins the man ahead
    const evs = p.events.slice(0, p.events.indexOf(P.finalEvent(p)) + 1); evs.forEach((e, i) => {
      const next = evs[i + 1]; if (next && e.on1.some((_, k) => next.at[k] !== e.to.filter((__, q) => e.on1.includes(e.on0[q]))[k])) fail('jumps between pitches', id);
      if (next) { steps++; const l = P.legsAt(e).filter((x) => !x.out); for (let k = 1; k < l.length; k++) if (l[k].to >= l[k - 1].to && l[k].to < 4) fail('mid-count crossing', id); if (e.moves.some((m) => m.t !== 'PA')) mid++; }
    });
    n[p.result] = (n[p.result] ?? 0) + 1; const outs = legs.filter((l) => l.out).length; if (p.result in P.FIELDED && outs !== (P.finalEvent(p).outs - (p.events.filter((e) => e.t !== 'SUB').at(-2)?.outs ?? p.outs0))) fail('outs differ', `${id} ${p.result} ${outs}`);
    if (!P.inPlay(p)) continue;
    const b = P.planBall(p), [, x, z] = D.SPOTS[b.fielder], d = Math.hypot(b.pick.x - x, b.pick.z - z), v = d / (b.reach - 0.75); if (!b.homer) { maxV = Math.max(maxV, v); reached++; sumReach += b.reach; } // nobody fields a home run
    if (![b.hang, b.rest, b.reach, b.land.x, b.pick.z].every(Number.isFinite)) fail('not finite', id);
    if (!b.homer && clearance(b.pick.x, b.pick.z).gap < 1.4) fail('picked up against the wall', id);
    if (b.caught) { const at = P.campSpot(b.land, b.fielder), { gap } = clearance(at.x, at.z); if (gap < 0.9) fail('caught in the wall', `${id} ${p.loc} ${gap.toFixed(2)} m`); }
    if (b.wall && Math.abs(clearance(b.wall.x, b.wall.z).gap - 0.15) > 0.1) fail('comes back off nothing', id);
    if (b.homer && Math.hypot(b.land.x, b.land.z) < wallAt(b.land.x, b.land.z)) fail('homer inside', id);
    if (b.caught) { const at = P.campSpot(b.land, b.fielder), from = b.land.clone().set(x, 0, z), run = R.campRun(from, at, P.reaction(b.fielder), b.reach); if (run && run.end > b.reach) fail('not under the ball in time', `${id} ${p.loc} ${p.traj} ${(run.end - b.reach).toFixed(2)} s`); }
    if (b.cut && b.reach > 4) fail('slow to a grounder', `${id} ${p.loc} ${p.hard} ${b.reach.toFixed(1)}`); if (b.caught && b.hang > 6.6) fail('hangs too long', `${id} ${p.loc} ${b.hang.toFixed(1)}`);
    if (P.isHit(p) && !b.homer && d / Math.max(0.1, b.hang - P.REACT) < 5.5 && !b.grounder && Math.hypot(b.land.x - x, b.land.z - z) / Math.max(0.1, b.hang - P.REACT) < 5.5) late++;
  }
}
console.log('plate appearances', total, n, '| events before the last', steps, 'with runners moving', mid, '| fastest fielder', maxV.toFixed(1), 'm/s | mean time to field', (sumReach / reached).toFixed(1), 's | could look catchable', late);
for (const [k, v] of Object.entries(bad)) console.log(k, v.length, v.slice(0, 5));
