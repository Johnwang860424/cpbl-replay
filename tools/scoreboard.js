// Paste into the page (dev server, opened with &t=0) to compare score, bases, outs and count on screen, the main board, the LED ribbon and the
// caption with the data at the end of every pitch.
// The count is worked out here from the pitches themselves, not taken from the one in the game file: a pitch that hits the batter is no ball,
// and there is a fourth ball only in a walk.
// The texts are worked out here from the data too: who came home and whether the batter is credited with it, how many pitches came before an
// intentional walk, how a strikeout ended. Only the name of the result (二壘安打, 滾地出局, ...) is taken from the menu, and on the board and
// the ribbon the word between 再見 and ！ is not looked at.
// NOT CHECKED says what could not be looked at: the board and the ribbon in a version of the page that does not tell what they say, and the man
// the board names when a runner's out ends the inning with the batter still up. After 95 s it stops: then it also names the plate appearances left.
// `out` has the first 40 faults and `bad` says how many there are. Set window.__only = [indices] first to look at just those, for instance those left.
async () => { const T0=Date.now(); while(!document.getElementById('load').classList.contains('off')) if(Date.now()-T0>30000) return 'LOADFAIL'; else await new Promise(r=>setTimeout(r,100));
 const S=document.getElementById('hits'), seek=document.getElementById('seek'), out=[]; let n=0; const run=[0,0]; const d0=window.__dbg.game; const T1=Date.now(), skipped=new Set();
 const read=()=>{ const b=document.getElementById('bug'); return [[...b.querySelectorAll('.team b')].map(x=>+x.textContent).join('-'),[...b.querySelectorAll('.bases rect')].map(r=>r.getAttribute('fill')!=='none'?1:0).join(''),b.querySelector('.count').textContent,b.querySelector('.outs').getAttribute('aria-label')].join(' '); };
 const ids=window.__only??[...S.options].map(o=>+o.value);
 for(const id of ids){ try{ window.__dbg.load(window.__dbg.game.pas[id]); }catch(e){ out.push([id,'ERR',e.message]); continue; } const d=window.__dbg, pa=d.game.pas[id]; if(document.getElementById('play').textContent!=='▶') document.getElementById('play').click();
  const live=d.ab.cuts.filter(c=>!c.shot.replay);
  for(let k=0;k<d.ab.scenes.length;k++){ const cs=live.filter(c=>c.scene===d.ab.scenes[k]), c=cs[cs.length-1], sc=d.ab.scenes[k], last=k===d.ab.scenes.length-1; const T=c.at+c.len-0.02; seek.value=T/d.TOTAL; seek.dispatchEvent(new Event('input')); await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))); n++;
   const at=window.__dbg.ab.at(+seek.value*d.TOTAL); if(at.scene!==sc) { out.push([id,k,'scene?']); continue; }
   const src=pa.events.find(e=>e.on0===sc.pitchEv.on0), m=b=>[1,2,3].map(x=>b&(1<<(x-1))?1:0).join(''); const after=pa.events.slice(pa.events.indexOf(src)+1).flatMap(e=>e.moves).filter(q=>q.run).length; const s=[...pa.score1]; if(!last) s[pa.half]-=after; 
   const struckBy=pa.result==='HBP'?pa.events.findLast(e=>e.t==='PITCH'):null; let b=0,st=0; for(const e of pa.events.slice(0,pa.events.indexOf(src)+1)){ if(e.code==='B'){ if(e!==struckBy&&(b<3||pa.result==='uBB')) b++; } else if(['S','SW','FT','TRY_BUNT','FOUL_BUNT'].includes(e.code)||(e.code==='F'&&st<2)) st++; } const count=`${b}–${st}`;
   const base=last?m(pa.bases1):[1,2,3].map(x=>src.to.some((b,q)=>b===x&&src.on1.includes(src.on0[q]))?1:0).join(''); const outs=last?pa.outs1:src.outs; const got=read(), want=[s.join('-'),base]; const g=got.split(' ');
   if(g[0]!==want[0]||g[1]!==want[1]||g[2]!==count||(outs<3&&!got.includes(outs+' 出局'))) out.push([id,k,got,want.join(' ')+' '+count+' '+outs]);
   // what is written: the outcome belongs to the last event, which is not always a pitch
   const ev=last?pa.events.findLast(e=>e.t!=='SUB'):src, came=[...ev.on0,pa.batter].filter((x,q,a)=>a.indexOf(x)===q&&ev.moves.some(v=>v.n===x&&v.run)), rbi=last?pa.rbi:0, side=pa.half?d.game.home:d.game.away, label=S.querySelector(`option[value="${id}"]`).textContent.split(' ').at(-1);
   const won=last&&pa.half===1&&pa.inn>=9&&pa.score0[1]<=pa.score0[0]&&pa.score1[1]>pa.score1[0], hit=['1B','2B','3B','HR','IHR'].includes(pa.result), ranOut=last&&!pa.result, no=(pa.half?d.game.numbers.home:d.game.numbers.away)[pa.batter]??'', is=(what,g,w)=>{ if(w instanceof RegExp?!w.test(g):g!==w) out.push([id,k,what,g,String(w)]); };
   if(!d.board) skipped.add('board and ribbon: this version does not tell what they say'); else if(won){ is('board',d.board.text,new RegExp(`^再見.+！ ${pa.batter}$`)); is('ribbon',d.board.ribbon,new RegExp(`^再見.+！　${pa.batter}　${side} 勝利$`)); } else {
    const who=rbi?pa.batter:came.join('、'); if(ranOut&&!came.length) skipped.add('whom the board names when a runner ends the inning');
    is('board',d.board.text,came.length?(rbi?`${who} ${rbi} 分打點！`:`${who} 回來得分！`):ranOut?new RegExp(`　${label}$`):last&&!hit?`${pa.batter}　${label}`:`打者　${no}　${pa.batter}`);
    is('ribbon',d.board.ribbon,came.length?`得分！　${who}　${side}`:new RegExp(`　${d.game.away} VS ${d.game.home}$`)); }
   const call=document.getElementById('call'), said=call.classList.contains('on')?call.textContent:'', has=(...w)=>{ for(const x of w) if(!said.includes(x)) out.push([id,k,'caption',said,`has to say ${x}`]); };
   if(!last) { for(const v of ev.moves) if(v.t!=='PA') has(v.n,...(v.run?['回本壘得分']:[])); if(!ev.moves.length&&said) out.push([id,k,'caption',said,'nothing happened']); }
   else if(ranOut) has(ev.moves.find(v=>v.out).n,label); else { const thrown=pa.events.filter(e=>e.t==='PITCH'), others=came.filter(x=>x!==pa.batter);
    has(pa.batter,won&&pa.result==='1B'?'再見安打':label,...(pa.result==='HR'?[came.length>1?`${came.length} 分砲`:'陽春砲']:others.length?[`${others.join('、')} 回本壘得分`]:[]),
     ...({SO:[{S:'沒有揮棒，被三振',FT:'擦棒被捕，三振出局',FOUL_BUNT:'兩好球後觸擊界外，三振出局'}[thrown.at(-1)?.code]??'揮棒落空'],IBB:[thrown.length?`投 ${thrown.length} 球後故意保送，上一壘`:'未投球，直接上一壘'],HBP:['被投球擊中，上一壘'],uBB:['選到四壞球，上一壘']}[pa.result]??[])); } }
  if(Date.now()-T1>95000){ const rest=ids.slice(ids.indexOf(id)+1); if(rest.length) skipped.add(`the time was up before ${rest.join(' ')}`); break; } }
 return {n,out:out.slice(0,40),bad:out.length,'NOT CHECKED':skipped.size?[...skipped]:'none'}; }
