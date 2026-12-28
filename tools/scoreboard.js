// Paste into the page (dev server) to compare score, bases, outs and count on screen with the data at the end of every pitch.
// The count is worked out here from the pitches themselves, not taken from the one in the game file: a pitch that hits the batter is no ball,
// and there is a fourth ball only in a walk.
// Set window.__only = [indices] first to limit it.
async () => { const T0=Date.now(); while(!document.getElementById('load').classList.contains('off')) if(Date.now()-T0>30000) return 'LOADFAIL'; else await new Promise(r=>setTimeout(r,100));
 const S=document.getElementById('hits'), seek=document.getElementById('seek'), out=[]; let n=0; const run=[0,0]; const d0=window.__dbg.game; const T1=Date.now();
 const read=()=>{ const b=document.getElementById('bug'); return [[...b.querySelectorAll('.team b')].map(x=>+x.textContent).join('-'),[...b.querySelectorAll('.bases rect')].map(r=>r.getAttribute('fill')!=='none'?1:0).join(''),b.querySelector('.count').textContent,b.querySelector('.outs').getAttribute('aria-label')].join(' '); };
 const ids=window.__only??[...S.options].map(o=>+o.value);
 for(const id of ids){ try{ window.__dbg.load(window.__dbg.game.pas[id]); }catch(e){ out.push([id,'ERR',e.message]); continue; } const d=window.__dbg, pa=d.game.pas[id]; if(document.getElementById('play').textContent!=='▶') document.getElementById('play').click();
  const live=d.ab.cuts.filter(c=>!c.shot.replay);
  for(let k=0;k<d.ab.scenes.length;k++){ const cs=live.filter(c=>c.scene===d.ab.scenes[k]), c=cs[cs.length-1], sc=d.ab.scenes[k], last=k===d.ab.scenes.length-1; const T=c.at+c.len-0.02; seek.value=T/d.TOTAL; seek.dispatchEvent(new Event('input')); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); n++;
   const at=window.__dbg.ab.at(+seek.value*d.TOTAL); if(at.scene!==sc) { out.push([id,k,'scene?']); continue; }
   const src=pa.events.find(e=>e.on0===sc.pitchEv.on0), m=b=>[1,2,3].map(x=>b&(1<<(x-1))?1:0).join(''); const after=pa.events.slice(pa.events.indexOf(src)+1).flatMap(e=>e.moves).filter(q=>q.run).length; const s=[...pa.score1]; if(!last) s[pa.half]-=after; 
   const struckBy=pa.result==='HBP'?pa.events.findLast(e=>e.t==='PITCH'):null; let b=0,st=0; for(const e of pa.events.slice(0,pa.events.indexOf(src)+1)){ if(e.code==='B'){ if(e!==struckBy&&(b<3||pa.result==='uBB')) b++; } else if(['S','SW','FT','TRY_BUNT','FOUL_BUNT'].includes(e.code)||(e.code==='F'&&st<2)) st++; } const count=`${b}–${st}`;
   const base=last?m(pa.bases1):[1,2,3].map(x=>src.to.some((b,q)=>b===x&&src.on1.includes(src.on0[q]))?1:0).join(''); const outs=last?pa.outs1:src.outs; const got=read(), want=[s.join('-'),base]; const g=got.split(' ');
   if(g[0]!==want[0]||g[1]!==want[1]||g[2]!==count||(outs<3&&!got.includes(outs+' 出局'))) out.push([id,k,got,want.join(' ')+' '+count+' '+outs]); }
  if(Date.now()-T1>95000){ out.push(['STOP',id]); break; } }
 return {n,out:out.slice(0,40),bad:out.length}; }
