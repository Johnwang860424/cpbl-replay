// Paste into the page (dev server) to check how fielders, catcher and umpire come to rest. For everybody who runs: `slide`, metres
// both feet move at once after he has pulled up (somebody standing on a foot scores 0); `glide`, the same for whoever fields the ball on
// his way there, as long as both are down, and in how long a way (a man who goes less than `near` metres has to step there: anything
// farther is a run, for a fly ball sooner than for a ground ball, which skids a little as it starts and ends); `turn`, the most he turns in one frame
// (degrees); `stop`, the most his hips' speed changes in one frame (m/s); `wall`, named only when it happens, metres he or his glove
// sinks into the wall round the field.
// Set window.__games = [[game id, [indices]], ...] first to choose; the default is the plate appearances of issue #15.
async () => { while(!document.getElementById('load').classList.contains('off')) await new Promise(r=>setTimeout(r,100));
 const {frame}=await import('/src/outline.ts'), rim=Array.from({length:1600},(_,i)=>frame(i/1600*2*Math.PI-Math.PI));
 const beyond=(q)=>{ let b=1e9, at; for(const e of rim){ const d=(q.x-e.x)**2+(q.z-e.z)**2; if(d<b){b=d;at=e;} } return (q.x-at.x)*at.nx+(q.z-at.z)*at.nz; };
 const BODY=['Hips','Spine2','Head','LeftArm','RightArm','LeftForeArm','RightForeArm','LeftHand','RightHand','LeftLeg','RightLeg','LeftToeBase','RightToeBase'], FLESH=.1;
 const inWall=(q)=>{ if(beyond(q.bonePos('Hips',new V()))<-3) return -9; let deep=Math.max(...BODY.map(b=>beyond(q.bonePos(b,new V()))+FLESH)); const m=q.meshes.get(q.glove); q.root.updateMatrixWorld(true); if(m) for(let i=0,P=m.geometry.attributes.position;i<P.count;i+=Math.ceil(P.count/60)) deep=Math.max(deep,beyond(m.getVertexPosition(i,new V()).applyMatrix4(m.matrixWorld))); return deep; };
 const D=window.__dbg, V=D.camera.position.constructor, AB=D.ab.constructor, a0=D.ab.last, out=[], T0=Date.now();
 for(const [g,ids] of window.__games??[['CPBL-2026-TaiwanSeries-G4',[2,20,33,87]],['CPBL-2026-G121',[13,22]],['CPBL-2026-G1',[64]],['CPBL-2026-G107',[27]]]){
  const game=await fetch(`games/${g}.json`).then(r=>r.json());
  for(const i of ids??game.pas.map(p=>p.i)){ if(Date.now()-T0>50000){ out.push('STOPPED at '+g+'#'+i); return out; } let ab; try{ ab=new AB(a0.squad,game,game.pas[i],a0.teams,a0.hq); }catch{ continue; } const p=ab.last;
   const who=new Map((p.cover??[]).map(c=>[c.p,c.run.end])); if(p.catchRun) who.set(p.catcher,p.catchRun.end); if(p.umpRun) who.set(p.ump,p.umpRun.end); if(p.ball) who.set(p.fielder,p.trot?.end??p.glide?.end??(p.tSet||p.tStop));
   const near=p.ball?.caught?2.2:2.45, st=new Map([...who.keys()].map(q=>[q,{s:0,g:0,w:-9,turn:0,stop:0,tt:0,ts:0}]));
   for(let t=p.tContact;t<p.tEnd;t+=1/60){ p.update(t,D.camera); for(const [q,end] of who){ const m=st.get(q), f=['LeftToeBase','RightToeBase'].map(b=>q.bonePos(b,new V())), low=Math.max(...f.map(a=>a.y))-q.root.position.y<.1, h=q.bonePos('Hips',new V()), y=q.root.rotation.y; if(m.f){ const v=f.map((a,k)=>Math.hypot(a.x-m.f[k].x,a.z-m.f[k].z)), sp=Math.hypot(h.x-m.h.x,h.z-m.h.z)*60, dy=Math.abs(Math.atan2(Math.sin(y-m.y),Math.cos(y-m.y)))*57.3; const both=Math.max(0,Math.min(...v)-.004); if(t>end) m.s+=both; else if(q===p.fielder){ if(low&&m.low) m.g+=both; m.a??=m.h; if(t<=p.tReach) m.way=Math.hypot(h.x-m.a.x,h.z-m.a.z); } if(dy>m.turn){m.turn=dy;m.tt=t;} if(m.v!==undefined&&Math.abs(sp-m.v)>m.stop){m.stop=Math.abs(sp-m.v);m.ts=t;} m.v=sp; } if(q===p.fielder&&(m.n=(m.n??0)+1)%3===0){ const w=inWall(q); if(w>m.w){m.w=w;m.tw=t;} } m.f=f; m.low=low; m.h=h; m.y=y; } }
   for(const [q,m] of st){ const bad=m.s>.35||m.g>.1&&m.way<near||m.w>.02||m.turn>12||m.stop>1.2; if(bad||!window.__badOnly) out.push(`${g.slice(10)}#${i} ${q===p.ump?'UMP':'F'+(p.players.indexOf(q)+1)}${q===p.fielder?'*':''} slide ${m.s.toFixed(2)}${q===p.fielder?` glide ${m.g.toFixed(2)} in ${(m.way??0).toFixed(1)}`:''} turn ${m.turn.toFixed(0)}@${m.tt.toFixed(2)} stop ${m.stop.toFixed(1)}@${m.ts.toFixed(2)}${m.w>.02?` wall ${m.w.toFixed(2)}@${m.tw.toFixed(2)}`:''}${bad?'  <<':''}`); }
   ab.dispose(); await new Promise(r=>setTimeout(r)); } }
 return out; }
