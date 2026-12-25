// Paste into the page (dev server) to check how fielders, catcher and umpire come to rest. For everybody who runs: `slide`, metres
// both feet move at once after he has pulled up (somebody standing on a foot scores 0); `turn`, the most he turns in one frame
// (degrees); `stop`, the most his hips' speed changes in one frame (m/s).
// Set window.__games = [[game id, [indices]], ...] first to choose; the default is the plate appearances of issue #15.
async () => { while(!document.getElementById('load').classList.contains('off')) await new Promise(r=>setTimeout(r,100));
 const D=window.__dbg, V=D.camera.position.constructor, AB=D.ab.constructor, a0=D.ab.last, out=[], T0=Date.now();
 for(const [g,ids] of window.__games??[['CPBL-2026-TaiwanSeries-G4',[2,20,33,87]],['CPBL-2026-G121',[13,22]],['CPBL-2026-G1',[64]],['CPBL-2026-G107',[27]]]){
  const game=await fetch(`games/${g}.json`).then(r=>r.json());
  for(const i of ids??game.pas.map(p=>p.i)){ if(Date.now()-T0>50000){ out.push('STOPPED at '+g+'#'+i); return out; } let ab; try{ ab=new AB(a0.squad,game,game.pas[i],a0.teams,a0.hq); }catch{ continue; } const p=ab.last;
   const who=new Map((p.cover??[]).map(c=>[c.p,c.run.end])); if(p.catchRun) who.set(p.catcher,p.catchRun.end); if(p.umpRun) who.set(p.ump,p.umpRun.end); if(p.ball) who.set(p.fielder,p.trot?.end??p.glide?.end??p.tStop??p.tReach+.75);
   const st=new Map([...who.keys()].map(q=>[q,{s:0,turn:0,stop:0,tt:0,ts:0}]));
   for(let t=p.tContact;t<p.tEnd;t+=1/60){ p.update(t,D.camera); for(const [q,end] of who){ const m=st.get(q), f=['LeftToeBase','RightToeBase'].map(b=>q.bonePos(b,new V())), h=q.bonePos('Hips',new V()), y=q.root.rotation.y; if(m.f){ const v=f.map((a,k)=>Math.hypot(a.x-m.f[k].x,a.z-m.f[k].z)), sp=Math.hypot(h.x-m.h.x,h.z-m.h.z)*60, dy=Math.abs(Math.atan2(Math.sin(y-m.y),Math.cos(y-m.y)))*57.3; if(t>end) m.s+=Math.max(0,Math.min(...v)-.004); if(dy>m.turn){m.turn=dy;m.tt=t;} if(m.v!==undefined&&Math.abs(sp-m.v)>m.stop){m.stop=Math.abs(sp-m.v);m.ts=t;} m.v=sp; } m.f=f; m.h=h; m.y=y; } }
   for(const [q,m] of st){ const bad=m.s>.35||m.turn>12||m.stop>1.2; if(bad||!window.__badOnly) out.push(`${g.slice(10)}#${i} ${q===p.ump?'UMP':'F'+(p.players.indexOf(q)+1)}${q===p.fielder?'*':''} slide ${m.s.toFixed(2)} turn ${m.turn.toFixed(0)}@${m.tt.toFixed(2)} stop ${m.stop.toFixed(1)}@${m.ts.toFixed(2)}${bad?'  <<':''}`); }
   ab.dispose(); await new Promise(r=>setTimeout(r)); } }
 return out; }
