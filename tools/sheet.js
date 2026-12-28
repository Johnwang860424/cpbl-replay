// Run `npm run compare` in web/, set window.__sheet (below) in the page it names and call start('sheet') in its console, then result(): every moment is
// there twice, the old version on the left and the new one beside it. start('sheet', 'new') shows the new one only. It takes the first of window.__games, or
// else CPBL-2026-TaiwanSeries-G4, in high quality unless window.__quality = 'low'.
// Or paste it into the page (dev server or live, opened with &t=0).
// It shows moments of play side by side, as a viewer gets them: each picture is the frame
// the page itself drew at that place on its timeline, with its own camera, name tags and all. It is a still: where the camera follows somebody it
// may be a little ahead of real playback, in which it lags. Look at this whenever a change can be seen in the picture.
// Set window.__sheet = [[plate appearance, pitch, [seconds after the ball gets there, ...]], ...] first: a row each, pitches counted from 1 (plays
// on the bases between them do not count, unlike in motion.js and compare.js).
// window.__who = 'ump', 'catcher', 'batter' or 'pitcher' cuts out the part of the picture round him, a third of its height; without it you get all
// of it.
// Panels of the page itself (score, pitch, caption) are not in the picture: a yellow frame shows where one lies over it.
// Only live play, no replays; a moment the page never shows is left black. Keep the page in front. The sheet lies over the page: take a screenshot.
// Start it or paste it again for another one, or call window.__sheetOff() to be rid of it. Returns the camera of each picture and the names in it (some may be hidden
// behind something).
async () => {
  const $ = (id) => document.getElementById(id), t0 = performance.now(); while (!$('load').classList.contains('off')) { if (performance.now() - t0 > 60000) throw new Error(`The page did not load: ${$('loadText').textContent}`); await new Promise((r) => setTimeout(r, 100)); }
  if ($('card').classList.contains('on')) throw new Error('A title card is up. Open the page with &t=0.');
  const rows = window.__sheet, who = window.__who; if (!rows?.length) throw new Error('Set window.__sheet first, for instance [[86, 4, [-0.1, 0.15, 0.75]]].');
  window.__sheetOff?.(); $('seek').step = 'any'; const D = window.__dbg, src = D.renderer.domElement, V = D.camera.position.constructor, cols = Math.max(...rows.map((r) => r[2].length)), said = [], { sheet, nth, of, name: whose } = window.__paper ?? { sheet: document.createElement('canvas'), nth: 0, of: 1, name: '' }; // the page of npm run compare gives both versions the same paper
  const W = innerWidth, H = innerHeight, w = W / cols / of, h = H / rows.length, sharp = devicePixelRatio, g = sheet.getContext('2d'); if (!window.__paper) { sheet.width = W * sharp; sheet.height = H * sharp; g.fillRect(0, 0, sheet.width, sheet.height); } g.setTransform(sharp, 0, 0, sharp, 0, 0); g.font = '14px sans-serif';
  for (const [r, [id, pitch, moments]] of rows.entries()) {
    const pa = D.game.pas.find((p) => p.i === id); if (!pa) throw new Error(`There is no plate appearance ${id}.`); D.load(pa);
    const { ab, TOTAL } = window.__dbg, s = ab.scenes.filter((x) => x.pitchEv.t === 'PITCH')[pitch - 1], cuts = ab.cuts.filter((c) => c.scene === s && !c.shot.replay); if (!cuts.length) throw new Error(`Plate appearance ${id} has no pitch ${pitch}.`);
    for (const [k, u] of moments.entries()) {
      const t = s.tContact + u, x = (k * of + nth) * w, y = r * h, name = `#${id} pitch ${pitch} ${u < 0 ? '' : '+'}${u} s`, label = (text) => { g.fillStyle = '#ff0'; g.fillText(whose ? `${whose} ${text}` : text, x + 5, y + 16, w - 10); };
      const cut = cuts.find((c) => t > c.shot.a && t < c.shot.b); if (!cut) { label(`${name}: not shown`); said.push(`${name}: not shown`); continue; }
      $('seek').value = String((cut.at + (t - cut.shot.a) / cut.shot.rate) / TOTAL); $('seek').oninput();
      await new Promise((done, fail) => { const late = setTimeout(() => fail(new Error('No frames are being drawn. Keep this page in front.')), 5000); requestAnimationFrame(() => requestAnimationFrame(() => { // the second frame there: on the first the names are still those of the shot before. Asked for after the page's own, so it has just drawn
        clearTimeout(late); if (Math.abs(s.now - t) > 0.01) return fail(new Error(`The page shows another moment than ${name}. Open it without mode=full.`)); const box = src.getBoundingClientRect(), px = src.width / box.width; let sw = src.width, sh = src.height, cx = sw / 2, cy = sh / 2;
        if (who) { const v = s[who].bonePos('Spine2', new V()).project(D.camera); cx = ((v.x + 1) / 2) * src.width; cy = ((1 - v.y) / 2) * src.height; sh = src.height / 3; sw = (sh * w) / h; }
        const z = Math.min(w / sw, h / sh), dx = x + (w - sw * z) / 2, dy = y + (h - sh * z) / 2, sx = cx - sw / 2, sy = cy - sh / 2; g.save(); g.beginPath(); g.rect(dx, dy, sw * z, sh * z); g.clip(); g.drawImage(src, sx, sy, sw, sh, dx, dy, sw * z, sh * z);
        g.strokeStyle = '#ff0'; for (const id of ['bug', 'pitch', 'call']) { const e = $(id), b = e.getBoundingClientRect(); if (id !== 'bug' && !e.classList.contains('on')) continue; g.strokeRect(dx + ((b.x - box.x) * px - sx) * z, dy + ((b.y - box.y) * px - sy) * z, b.width * px * z, b.height * px * z); } g.restore(); label(name);
        const inside = (p) => { const v = p.tag.getWorldPosition(new V()).project(D.camera), X = ((v.x + 1) / 2) * src.width, Y = ((1 - v.y) / 2) * src.height; return v.z < 1 && X > Math.max(0, sx) && X < Math.min(src.width, sx + sw) && Y > Math.max(0, sy) && Y < Math.min(src.height, sy + sh); };
        said.push(`${name}: camera ${D.camera.position.toArray().map((q) => q.toFixed(1)).join(' ')}, names ${s.players.filter((p) => p.root.visible && p.tag.visible && inside(p)).map((p) => p.name).join(' ') || 'none'}`); done();
      })); });
    }
  }
  if (window.__paper) return said; sheet.style.cssText = `position:fixed;inset:0;z-index:99999;width:${W}px;height:${H}px`; document.body.append(sheet); window.__sheetOff = () => sheet.remove(); return said;
}
