// Run `npm run compare` in web/ and call start('motion') in the console of the page it names, then result(): it runs this in the old and in the new version and
// lists what is wrong only in the new one, then what is there more often or worse, and of the rest only how much there is. start('motion', 'new') looks at
// the new version only and gives what this gives when it is pasted, for each game by its id. There it goes on until all plate appearances of
// two games are done, and result() says how far it is; choose with window.__games = [[game id, [indices]], ...] (leave out the indices for the whole game).
// How often: for `heads` and `hands` how many times it happens, for everything else in how many frames (60 a second).
// `feet` is not held against each other: window.__found has what this gave for both versions.
// Or paste it into the page (dev server, or old/ and new/ of `npm run compare`, with ?q=low&t=0): it then takes the game of that page, for 50 s.
// It samples live play in every scene of every plate appearance at 60 Hz. Lists hips that go too fast, change speed at once or run sideways, bodies that spin, heads that jump up or down, people whose lower foot is
// off or under the ground (the other one is not looked at), people in one another, a ball too fast or under the ground, and, for the last scene of each
// plate appearance, how near runners' feet come to the bases they pass and stop at (`feet`, metres). Where the bases are it reads
// from the page.
// `heads` has the heads that turn 10 degrees or more in one frame: 600 a second is about as fast as anybody can turn his head, so these look like a
// snap. They are put together by who it is and, for pitcher, catcher, batter and umpire, by the tenth of a second counted from the ball's arrival: what
// happens on every pitch takes one line, and something new gets a line of its own. Each says how often, and the worst three with degrees and plate
// appearance.scene. How fast somebody goes is measured at the hips, because the root can look smooth while the body jumps.
// `hands` has the hands that jump: the wrist or the hand itself goes in one frame far quicker than in the frames on either side of it. A pose that
// switches over does that, but a swing, a throw or a stride is quick for several frames on end. A wrist has to be 4.5 m/s off the middle of what it does
// before and after (in a sprint it gets to 4.4), a hand has to turn 20 degrees farther than in either (without a jump it gets to 18), or to turn and
// be back in the next, within 20 degrees less than it turned. Put together
// like `heads`; each says how much the speed changed from one frame to the next, or how far the hand turned in that one. A jump inside a clip can fall
// half in one frame and half in the next, and then goes unseen, and so does one in the first or last frame of a shot or of somebody's stay: what is
// listed for one man may happen to others who do the same. Left-handers are mirrored: their LeftHand is on the right.
// `pitch` counts scenes, plays on the bases between pitches included, as in compare.js; sheet.js counts pitches only.
// `NOT CHECKED` comes first in the result, and has to say `none`. Otherwise it names the plate appearances that had no turn before time ran out (50 s, when pasted),
// or says that `feet` was left out, in a version of the page that does not tell where the bases are.
// To cut a game into parts when pasting, run it in several tabs at once with window.__part = [1, 3], [2, 3] and [3, 3]: every third plate appearance each.
// Set window.__only = [indices] first to look at just those, whatever the part, for instance what was not checked.
// window.__lastOnly = true skips the lead-up pitches.
async () => { const t0=Date.now(); while(!document.getElementById('load').classList.contains('off')){ if(Date.now()-t0>40000) return 'LOADFAIL '+document.getElementById('loadText').textContent; await new Promise(r=>setTimeout(r,100)); }
 const d=window.__dbg, part=window.__part??[1,1], want=window.__only??[...document.querySelectorAll('#hits option')].map(o=>+o.value).filter((_,k)=>k%part[1]===part[0]-1), left=new Set(want), out=[], heads=(window.__heads={}), hands=(window.__hands={}), WRIST_OFF=4.5 /* m/s */, TURN_OFF=20 /* degrees */, PATIENCE=window.__patience??50000 /* ms; the page of npm run compare has all the time */, G=d.game.id.replace('CPBL-2026-',''), problems=(window.__problems=[]) /* for that page, which holds two versions against each other */; if(!want.length) throw new Error('Nothing to check: look at window.__only and window.__part.'); const started=Date.now(); const r2=x=>+x.toFixed(2);
 const worst=(o,digits=0)=>Object.fromEntries(Object.entries(o).sort((a,b)=>b[1].length-a[1].length).map(([k,l])=>[k,`${l.length} times, worst ${l.toSorted((a,b)=>b.v-a.v).slice(0,3).map(e=>`${e.v.toFixed(digits)} in ${e.where}`).join(', ')}`]));
 const Vec=d.camera.position.constructor, BASES=d.BASES, HANDS=['LeftHand','RightHand'], turned=(a,o)=>Math.acos(Math.max(-1,Math.min(1,(a.reduce((x,v,k)=>x+v.dot(o[k]),0)-1)/2)))*180/Math.PI;
 for(const id of want){ const pa=d.game.pas[id]; d.load(pa); const ab=window.__dbg.ab; for(const p of (window.__lastOnly?[ab.last]:ab.scenes)){ const live=p.shots.filter(s=>!s.replay); const dt=1/60, n0=ab.scenes.indexOf(p)+1;
  const names=new Map(), turning=new Map(), jumping=new Map(), role=q=>({BAT:'batter',UMP:'umpire',F1:'pitcher',F2:'catcher',RUN:'runners',MATE:'teammates'}[names.get(q).split(' ')[0]]??'fielders'), when=(q,t)=>/s$/.test(role(q))?'':` at ${(t-p.tContact).toFixed(1).replace('-0.0','0.0')} s`; p.players.forEach((q,i)=>names.set(q,(q===p.batter?'BAT ':p.movers.some(m=>m.p===q)?'RUN ':i<9?'F'+(i+1)+' ':q===p.ump?'UMP ':'MATE ')+q.name));
  const ev={}; const note=(k,n,t,v,bigger=true)=>{const K=k+' '+n; const e=ev[K]??={what:k,who:n,bigger,n:0,first:r2(t),v,at:r2(t)}; e.n++; if(bigger?v>e.v:v<e.v){e.v=v;e.at=r2(t);} };
  const feet={}; if(BASES) p.movers.forEach(m=>feet[m.p.name]=[0,1,2,3].map(()=>[9,0]));
  for(const s of live){ let prev=null, pb=null; for(let t=s.a;t<=s.b+1e-6;t+=dt){ p.update(t,d.camera); const now=new Map();
    for(const q of p.players){ if(!q.root.visible) continue; q.root.updateWorldMatrix(true,true); const at=n=>new Vec().setFromMatrixPosition(q.bone(n).matrixWorld), h=at('Hips'), l=at('LeftToeBase'), r=at('RightToeBase'), hd=q.root.rotation.y, lu=at('LeftUpLeg'), ru=at('RightUpLeg'), hh=at('Head'), axes=n=>[0,1,2].map(k=>new Vec().setFromMatrixColumn(q.bone(n).matrixWorld,k).normalize()), ax=axes('Head'), hand=HANDS.map(n=>({at:at(n),ax:axes(n)})); now.set(q,{h,l,r,hd,lu,ru,hh,ax,hand}); }
    if(prev) for(const [q,a] of now){ const o=prev.get(q); if(!o) continue; const n=names.get(q); const hs=Math.hypot(a.h.x-o.h.x,a.h.z-o.h.z)/dt;
      const turn=turned(a.ax,o.ax); if(turn>=10){ const e=turning.get(q); if(e&&t-e.t<.05){ e.t=t; e.v=Math.max(e.v,turn); } /* still the same turn */ else { const l=heads[role(q)+when(q,t)]??=[], now_={where:`#${id}.${n0}`,t,v:turn}; l.push(now_); turning.set(q,now_); } }
      a.hand.forEach((next,k)=>{ const mid=o.hand[k], last=mid.before; next.v=next.at.clone().sub(mid.at).divideScalar(dt); next.turn=turned(next.ax,mid.ax); mid.before=null; if(mid.v) next.before=mid; if(!last) return; // `mid` is the frame looked at, now that the one after it is known
        const tell=(what,v)=>{ const e=jumping.get(names.get(q)+k+what); if(e&&t-dt-e.t<.05){ e.t=t-dt; e.v=Math.max(e.v,v); return; } /* still the same jump */ const now_={where:`#${id}.${n0}`,t:t-dt,v,what:`${HANDS[k]} ${what}`,who:role(q)+when(q,t-dt)}; (hands[`${role(q)}, ${HANDS[k]} ${what}${when(q,t-dt)}`]??=[]).push(now_); jumping.set(names.get(q)+k+what,now_); };
        if(mid.v.distanceTo(next.v.clone().add(last.v).multiplyScalar(.5))>=WRIST_OFF) tell('moves (m/s)',Math.max(mid.v.distanceTo(last.v),mid.v.distanceTo(next.v))); if(mid.turn-Math.max(next.turn,last.turn)>=TURN_OFF||Math.min(mid.turn,next.turn)-turned(next.ax,last.ax)>=TURN_OFF /* there and back again */) tell('turns (degrees)',mid.turn); });
      if(hs>9.5) note('hipFast',n,t,r2(hs));
      let dh=Math.abs(Math.atan2(Math.sin(a.hd-o.hd),Math.cos(a.hd-o.hd))); if(dh/dt>12) note('spin rad/s',n,t,r2(dh/dt));
      if(o.vh!==undefined && Math.abs(hs-o.vh)>2.5) note('hipJerk',n,t,r2(Math.abs(hs-o.vh))); a.vh=hs;
      // body facing vs travel
      const sgn=q.mirror?-1:1; let ax=(a.lu.x-a.ru.x)*sgn, az=(a.lu.z-a.ru.z)*sgn; /* left - right; forward = up x? */ const fx=-az, fz=ax; const fl=Math.hypot(fx,fz)||1; const vx=(a.h.x-o.h.x)/dt, vz=(a.h.z-o.h.z)/dt;
      if(hs>2.5){ const c=(fx*vx+fz*vz)/(fl*hs); if(c<0.3) note('notFacing(cos)',n,t,r2(c),false); }
      const lo=Math.min(a.l.y,a.r.y); // the toes of the lower foot: the other one may be anywhere
      if(lo>0.45) note('offGround',n,t,r2(lo)); if(lo<-0.12) note('underGround',n,t,r2(lo),false);
      if(Math.abs(a.hh.y-o.hh.y)/dt>5) note('headJump',n,t,r2(Math.abs(a.hh.y-o.hh.y)/dt));
    }
    const L=[...now]; for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){ const D=Math.hypot(L[i][1].h.x-L[j][1].h.x,L[i][1].h.z-L[j][1].h.z); if(D<0.6) note('overlap',names.get(L[i][0])+' x '+names.get(L[j][0]),t,r2(D),false); }
    if(BASES) for(const m of p.movers){ const a=now.get(m.p); if(!a) continue; BASES.forEach(({x,z},k)=>{ for(const f of ['l','r']){ const D=Math.hypot(a[f].x-x,a[f].z-z); if(D<feet[m.p.name][k][0]) feet[m.p.name][k]=[r2(D),r2(t)]; } }); }
    const b=p.ballPos(t,new Vec()); if(pb){ const v=b.distanceTo(pb)/dt; if(v>(t<p.tContact+.05?48:58)) note('ballFast','ball',t,r2(v)); if(t>p.tRelease+.02 && t<(p.tReach??p.tContact)+0.02 && b.y<0) note('ballUnder','ball',t,r2(b.y),false);} pb=b.clone(); prev=now; } }
  for(const e of Object.values(ev)) problems.push({what:e.what,who:e.who.trim(),where:`${G} #${id}.${n0}`,bad:e.bigger?e.v:-e.v,as:`${e.v}`,n:e.n});
  const list=Object.entries(ev).map(([k,e])=>`${k} n${e.n} from${e.first} worst ${e.v}@${e.at}`); if(list.length||p===ab.last) out.push({id,pitch:n0,b:pa.batter,res:pa.result,code:p.pitchEv.code,tc:r2(p.tContact),end:r2(p.tEnd),ev:list,feet:BASES&&p===ab.last?p.movers.filter(m=>m.run).map(m=>`${m.p.name} ${m.leg.from}>${m.leg.to} ${feet[m.p.name].map((x,k)=>k===m.leg.to%4||(k>m.leg.from&&k<m.leg.to)?k+'='+x[0]:'').filter(Boolean)}`):undefined}); }
  left.delete(id); window.__progress=`${want.length-left.size} of ${want.length} plate appearances`; if(Date.now()-started>PATIENCE) break; await new Promise(r=>{ const c=new MessageChannel(); c.port1.onmessage=()=>{ c.port1.close(); r(); }; c.port2.postMessage(0); }); /* a timer would be held up in a tab that is not in front */ }
 for(const [who,l] of Object.entries(heads)) for(const e of l) problems.push({what:'head turns (degrees)',who,where:`${G} ${e.where}`,bad:e.v,as:e.v.toFixed(0)}); for(const e of Object.values(hands).flat()) problems.push({what:e.what,who:e.who,where:`${G} ${e.where}`,bad:e.v,as:e.v.toFixed(1)});
 return {'NOT CHECKED':[...(left.size?[[...left].join(' ')]:[]),...(BASES?[]:['`feet`: this version does not tell where the bases are'])].join('; ')||'none',checked:want.length-left.size,seconds:Math.round((Date.now()-started)/1000),heads:worst(heads), hands:worst(hands,1),found:out}; }
