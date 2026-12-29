import * as THREE from 'three';
import type { AtBat } from './atbat';
import { STRIKE } from './diamond.ts';
import { PITCH } from './pitchtypes';
import { codeOf, finalEvent, inPlay, isHit, labelOf, lineScore, ranLabel, ranOut, type Game, type PA } from './plan.ts';
import type { Stadium } from './stadium';
import type { Stage } from './stage';
import { team } from './teams';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const FIELD: Record<string, string> = { '7': '左外野', '8': '中外野', '9': '右外野', '78': '左中外野', '89': '右中外野', '3': '一壘方向', '4': '二壘方向', '5': '三壘方向', '6': '游擊方向', '34': '一、二壘間', '56': '三遊間', '1': '投手前', '13': '投手前', '15': '投手前', '2': '本壘前', '23': '本壘前', '25': '本壘前' };
const where = (pa: PA) => pa.loc?.endsWith('F') ? '界外' : FIELD[/^\d+/.exec(pa.loc ?? '')?.[0] ?? ''] ?? '', how = (pa: PA) => ({ G: '滾地', L: '平飛', F: '高飛', P: '內野高飛' })[pa.traj ?? ''] ?? '';
/** What a short message can say. */
const MESSAGES = { uncopied: '無法複製，請從網址列複製', slow: '畫面不夠順，已改用輕量版' };
/** Count, outs, runs and bases as they stand on screen. */
interface Now { /** Batting side's runs when the scene opened. */ base: number; /** Who has scored since, in order. */ scored: string[]; on: number; b: number; s: number; outs: number; /** The scene that ends the plate appearance. */ last: boolean; done: boolean }
/** The bases on a plan of the diamond: `at` says where first, second and third are, `on` who is there (1, 2, 4). */
const bags = (on: number, size: number, at: [number, number][]) => at.map(([x, y], i) => `<rect x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}" transform="rotate(45 ${x} ${y})" fill="${on & (1 << i) ? '#f5b700' : 'none'}" stroke="#f5b700" stroke-width="1.5"/>`).join('');

/** What is on screen: a moment `t` of one scene of the plate appearance, live or as a replay. `next`: the plate appearance whose title card is up, or null; also null while the page loads, though the first card may be up by then. `secret`: behind a card or the loading screen, where nothing may be read out. */
export interface Moment { play: Stage; t: number; replay: boolean; next: PA | null; secret: boolean }

/** Writes the scoreboard, caption, pitch panel, title card, menu, short message and page title, and the texts for the main board and the ribbon in the dome. It is told what there is to show, and changes nothing of that. */
export class Panels {
  private readonly title: RegExpExecArray | null;
  /** The plate appearance on the field, and the caption of each of its scenes. */
  private ab!: AtBat; private calls: string[] = [];
  /** What is up now, so that it is not written again while it stays the same: screen readers read out what changes. -1 or empty: nothing, or to be written anew. */
  private callKey = -1; private bugKey = ''; private pitchKey = '';
  /** `reel` and `shown`: the key plate appearances and all that can be played. `show` puts texts on the main board and the ribbon. */
  constructor(private game: Game, private reel: PA[], private shown: PA[], private show: Stadium['show']) {
    const title = (this.title = /TaiwanSeries-G(\d+)/.exec(game.id));
    document.title = `${title ? `${game.date.slice(0, 4)} 台灣大賽第 ${title[1]} 戰` : `${game.season} ${game.away} VS ${game.home}`} 3D 重播`;
    $('hits').innerHTML = shown.map((p) => `<option value="${p.i}">${this.entry(p, true)}</option>`).join('');
  }
  /** Writes caption, pitch panel and scoreboard anew the next time. */
  forget() { this.bugKey = this.pitchKey = ''; this.callKey = -1; }
  /** Another plate appearance is on the field: works out its captions. */
  load(ab: AtBat) {
    const { game } = this, { pa } = ab; this.ab = ab; this.forget();
    const last = ab.last, side = pa.half, team_ = side ? game.home : game.away, we = side ? pa.homeWE : 1 - pa.homeWE, names = last.scorers.filter((n) => n !== pa.batter), runs = last.scores.length, code = codeOf(last.pitchEv), pitches = pa.events.filter((e) => e.t === 'PITCH').length;
    const gone = (finalEvent(pa)?.moves ?? []).filter((m) => m.out && m.n !== pa.batter).map((m) => m.n);
    const too = pa.result === 'SO' || pa.result === 'uBB' ? (finalEvent(pa)?.moves ?? []).filter((m) => m.n !== pa.batter && (pa.result === 'SO' || m.t !== 'ADVANCE')).map((m) => `，${m.n} ${ranLabel(m)}`).join('') : '';
    const tried = isHit(pa) ? last.movers.find((m) => m.p === last.batter && m.leg.out) : undefined;
    const how_ = inPlay(pa) ? `${where(pa)}${code?.bunt ? '觸擊' : pa.loc!.endsWith('F') && pa.traj === 'P' ? '高飛' : how(pa)}${gone.length ? `，${gone.join('、')} 出局` : ''}${tried ? `，${pa.batter} 搶攻${'一二三本'[tried.leg.to - 1]}壘出局` : ''}` : (pa.result === 'SO' ? code?.out ?? '三振出局' : pa.result === 'HBP' ? '被投球擊中，上一壘' : pa.result === 'IBB' ? (pitches ? `投 ${pitches} 球後故意保送，上一壘` : '未投球，直接上一壘') : '選到四壞球，上一壘') + too;
    const thrown = ranOut(pa);
    this.calls = ab.scenes.map((x) => x.pitchEv.moves.filter((m) => m.t !== 'PA').map((m) => { const i = x.pitchEv.on0.indexOf(m.n), to = m.run ? 4 : x.pitchEv.to[i]; return `<h1>${m.n} ${ranLabel(m)}</h1><p>${m.out ? `在${'一二三本'[(to ?? 1) - 1]}壘${to === 4 ? '前' : ''}出局` : to === 4 ? '回本壘得分' : to ? `上${'一二三'[to - 1]}壘` : ''}</p>`; }).join(''));
    if (thrown) this.calls[this.calls.length - 1] = `<h1>${thrown.n} ${ranLabel(thrown)}</h1><p>三人出局，${pa.batter} 的打席下一局重新開始<br>${team_}勝率 <b>${(we * 100).toFixed(1)}%</b> → <b>${THREE.MathUtils.clamp((we + pa.wpa) * 100, 0, 100).toFixed(1).replace(/\.0$/, '')}%</b></p>`;
    else this.calls[this.calls.length - 1] = `<h1>${pa.batter} ${last.walkoff ? '再見' : ''}${last.walkoff && pa.result === '1B' ? '安打' : labelOf(pa)}</h1><p>${how_}${pa.result === 'HR' ? '，' + (runs > 1 ? `${runs} 分砲` : '陽春砲') : names.length ? `，${names.join('、')} 回本壘得分` : ''}<br>${team_}勝率 <b>${(we * 100).toFixed(1)}%</b> → <b>${THREE.MathUtils.clamp((we + pa.wpa) * 100, 0, 100).toFixed(1).replace(/\.0$/, '')}%</b></p>`;
  }
  private scoreboard({ base, scored, on, b, s: st, outs, last, done: over }: Now) {
    const { game, title, ab } = this, { pa } = ab;
    const n = scored.length, rbi = last ? Math.min(n, pa.rbi) : 0, who = rbi ? pa.batter : scored.join('、'); // when he is credited with only some of the runs, the game file does not say which (convert.py leaves out the source's isRBI): the first ones count as his
    const s = [...pa.score0]; s[pa.half] = base + n; const walk = last && ab.last.walkoff && n > 0;
    $('bug').innerHTML = `<div class="teams"><div class="team" style="--t:${team(game.away).jersey}">${game.away}<b>${s[0]}</b></div><div class="team" style="--t:${team(game.home).jersey}">${game.home}<b>${s[1]}</b></div></div><div class="state"><span>${pa.inn} 局${pa.half ? '下' : '上'}</span><svg class="bases" viewBox="0 0 44 32">${bags(on, 12, [[33, 21], [22, 10], [11, 21]])}</svg><span class="count">${b}–${st}</span><span class="outs" aria-label="${outs} 出局">${[0, 1].map((i) => `<i class="${i < outs ? 'on' : ''}"></i>`).join('')}</span></div>`;
    const before_ = game.pas.filter((p) => p.i < pa.i).at(-1)?.score1[pa.half] ?? 0, rows = lineScore(game, pa.i, false), now = rows[pa.half], done = walk; now[pa.inn - 1] = (now[pa.inn - 1] ?? 0) + n + base - before_; if (!done && pa.half === 1 && !now[pa.inn - 1] && !n && pa.inn > 9) now[pa.inn - 1] = null;
    const finish = pa.result === 'HR' ? '全壘打' : isHit(pa) ? '安打' : pa.result === 'HBP' ? '觸身球' : inPlay(pa) ? labelOf(pa) : '保送', num = (pa.half ? game.numbers.home : game.numbers.away)[pa.batter] ?? '', label = title ? `台灣大賽 第 ${title[1]} 戰` : game.season;
    this.show({ rows, big: n > 0, text: done ? `再見${finish}！ ${pa.batter}` : rbi ? `${who} ${rbi} 分打點！` : n ? `${who} 回來得分！` : over && !isHit(pa) ? `${pa.batter}　${labelOf(pa)}` : `打者　${num}　${pa.batter}`, ribbon: done ? `再見${finish}！　${pa.batter}　${game.home} 勝利` : n ? `得分！　${who}　${pa.half ? game.home : game.away}` : `${label}　${game.away} VS ${game.home}` });
  }

  /** The panel for the latest pitch thrown, or for none yet. */
  private pitch(sc: Stage | undefined, landed: boolean) {
    const { ab } = this, { pa } = ab;
    // the zone from the pitcher's side, as the broadcast camera sees it; in the units of the game file
    const all = ab.scenes.filter((x) => x.pitchEv.t === 'PITCH'), n = sc ? all.indexOf(sc) + 1 : 0, upto = n - (landed || !n ? 0 : 1), dots = all.slice(0, upto).map((x, i) => ({ e: x.pitchEv, i })).filter(({ e }) => e.x != null && e.y != null && e.t === 'PITCH');
    const cl = (v: number, m: number) => Math.max(-m, Math.min(m, v)), dot = ({ e, i }: { e: Stage['pitchEv']; i: number }) => { const x = cl(e.x!, 118), y = -cl(e.y!, 118), now = i === upto - 1 && landed; return `<g opacity="${now || !landed ? 1 : 0.72}"><circle cx="${x}" cy="${y}" r="${now ? 15 : 12}" fill="${PITCH[e.type ?? '']?.[1] ?? '#fff'}" stroke="${now ? '#fff' : 'rgba(0,0,0,.5)'}" stroke-width="${now ? 3.5 : 1.5}"/><text x="${x}" y="${y + 5.5}" text-anchor="middle" font-size="16" font-weight="800" fill="#10141c">${i + 1}</text></g>`; };
    const w = STRIKE.wide / 2 / STRIKE.unit, h = STRIKE.high / 2 / STRIKE.unit, x = Math.round(w / 3), y = Math.round(h / 0.3) / 10 /* thirds, less than 0.1 off, as these lines have always been drawn */, zone = `<svg class="z" viewBox="-135 -135 270 270" role="img" aria-label="進壘點"><rect x="${-w}" y="${-h}" width="${2 * w}" height="${2 * h}" fill="rgba(255,255,255,.06)" stroke="#fff" stroke-width="3"/><path d="M${-x}${-h}V${h}M${x}${-h}V${h}M${-w}${-y}H${w}M${-w} ${y}H${w}" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/>${dots.map(dot).join('')}</svg>`;
    const kinds = [...new Set(all.slice(0, n).map((x) => x.pitchEv.type ?? ''))].filter((k) => PITCH[k]).map((k) => `<li><i style="background:${PITCH[k][1]}"></i>${PITCH[k][0]}</li>`).join('');
    // only #thrown is read out when it changes, and an empty one is kept from screen readers: a new batter is not a new pitch
    const e = sc?.pitchEv; $('thrown').innerHTML = `<div class="kph"${e ? '' : ' aria-hidden="true"'}>${e?.kph ?? '–'}<small>km/h</small></div><div class="t">${PITCH[e?.type ?? '']?.[0] ?? ''}</div><div class="r">${e ? `第 ${n} 球` : ''}${e && landed ? ` · ${sc === ab.last && pa.result === 'HBP' ? '觸身球' : codeOf(e)?.said ?? ''}` : ''}</div>`;
    $('spots').innerHTML = `${zone}<ul class="kinds" aria-label="球種圖例">${kinds}</ul><div class="m">投手 ${(e ?? all[0]?.pitchEv)?.pitcher || pa.pitcher}<br>打者 ${pa.batter}</div>`;
  }

  /** Puts up the title card of a plate appearance; `full`: in the full game, where they are counted differently. */
  card(p: PA, full: boolean) {
    const { game, reel, shown } = this;
    const e = p.events.find((x) => x.t !== 'SUB')!, on = e.at.reduce((m, b) => m | (1 << (b - 1)), 0), outs = e.outs - e.moves.filter((m) => m.out).length, names = e.at.slice().sort().map((b) => '一二三'[b - 1]), s = [...p.score0], n = reel.indexOf(p), k = shown.indexOf(p);
    s[p.half] -= p.events.slice(0, -1).flatMap((x) => (x === finalEvent(p) ? [] : x.moves)).filter((m) => m.run).length;
    $('card').innerHTML = `<div class="in"><div class="n">${full || n < 0 ? `第 ${k + 1} 個打席${n < 0 ? '' : '　★ 關鍵打席'}` : `關鍵打席 ${n + 1} / ${reel.length}`}</div><div class="when">${p.inn} 局${p.half ? '下' : '上'}</div><div class="score"><span style="--t:${team(game.away).jersey}">${game.away}</span><b>${s[0]} : ${s[1]}</b><span style="--t:${team(game.home).jersey}">${game.home}</span></div><div class="sit"><svg viewBox="0 0 54 38" aria-hidden="true">${bags(on, 14, [[41, 26], [27, 12], [13, 26]])}</svg><span>${outs ? `${outs} 出局` : '無人出局'}，${names.length === 3 ? '滿壘' : names.length ? `${names.join('、')}壘有人` : '壘上無人'}</span></div><div class="vs">投手 <b>${e.pitcher}</b>　對　打者 <b>${p.batter}</b></div></div>`;
    $('card').classList.add('on');
  }
  /** Takes the title card away, and says what had to wait for that. */
  uncover() { $('card').classList.remove('on'); const { waiting } = this; this.waiting = null; if (waiting) this.say(waiting); }

  private entry(p: PA, told: boolean) { return `${this.reel.includes(p) ? '★ ' : ''}${p.inn}${p.half ? '下' : '上'} ${p.batter}${told ? ` ${labelOf(p)}` : ''}`; }
  private hushed = new Set<number>();
  /** The menu keeps the result of the plate appearance on the field to itself until it has happened (`told`), and, while a card is up once the page has loaded, that of the `next` one as well. */
  private menu(told: boolean, next: PA) {
    const { pa } = this.ab, pick = $('hits'); for (const p of new Set([pa, next])) { const o = pick.querySelector(`option[value="${p.i}"]`), s = this.entry(p, told && p === pa); if (o && o.textContent !== s) o.textContent = s; }
    for (const o of pick.querySelectorAll('option')) { const i = Number(o.value); if (i !== pa.i && i !== next.i && this.hushed.delete(i)) o.textContent = this.entry(this.game.pas[i], true); } this.hushed.add(pa.i); this.hushed.add(next.i);
  }

  private saying = 0;
  /** The latest message that has to wait for the title card to go: like on screen, there is only one. */
  private waiting: keyof typeof MESSAGES | null = null;
  /** Puts up a short message for five seconds, once no title card covers it any more. */
  say(what: keyof typeof MESSAGES) { if ($('card').classList.contains('on')) { this.waiting = what; return; } $('toast').textContent = MESSAGES[what]; $('toast').classList.add('on'); clearTimeout(this.saying); this.saying = window.setTimeout(() => $('toast').classList.remove('on'), 5000); }

  /** What there is to read at this moment. */
  update({ play, t, replay, next, secret }: Moment) {
    const { ab } = this, last = play === ab.last;
    const landed = t > play.tContact - 0.03, told = play.told, i = ab.scenes.indexOf(play), earlier = ab.scenes.slice(0, Math.max(0, i)).reverse().find((x) => x.pitchEv.t === 'PITCH'), before = earlier?.pitchEv, ev = play.pitchEv, thrown = !!play.pitch;
    { // the caption is written when it is shown, not before: screen readers announce it the moment it is in the page
      const show = !replay && t > told && !secret, k = show ? i : -1; if (k !== this.callKey) { this.callKey = k; if (show && this.calls[i]) $('call').innerHTML = this.calls[i]; } $('call').classList.toggle('on', show); } $('replayTag').classList.toggle('on', replay);
    $('pitch').classList.toggle('on', !secret); if (!secret) { // the last pitch stays up until the next one is on its way; a replay shows it as it ended
      const own = replay || (thrown && t > play.tRelease + 0.1), latest = own ? play : earlier, there = !own || replay || landed, pk = `${latest ? ab.scenes.indexOf(latest) : -1}|${there}`; if (pk !== this.pitchKey) { this.pitchKey = pk; this.pitch(latest, there); } }
    const st = ab.states[i], moved = !replay && t > play.still, out = !replay && t > play.outAt, count = landed && thrown && !play.ball ? ev : before; // one that is hit into play changes no count
    const now: Now = { base: st.runs, scored: replay ? [] : play.scored(t), on: moved ? st.on1 : replay ? st.on0 : play.bases(t), b: Math.min(count?.b ?? 0, 4), s: Math.min(count?.s ?? 0, 3), outs: out ? st.outs1 : st.outs0, last, done: last && !replay && t > play.known };
    const k = JSON.stringify(now); if (k !== this.bugKey) { this.bugKey = k; this.scoreboard(now); }
    this.menu(last && !next && (replay || t > told), next ?? ab.pa);
  }
}
