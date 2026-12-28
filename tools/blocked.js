// Paste into the page (dev server, opened with &t=0) to list when somebody stands between the camera and its subject (被擋, by whom), and when the subject
// is out of the picture or at its very edge (出鏡; not said while somebody is in the way too), replays included. It looks every 0.15 s at the key plate appearances. The subject is the runner the shot
// is about, the fielder or the batter; a shot that follows a batted ball has none, and is left out.
// `out` has for each plate appearance the kind of shot and what is wrong with it, with the first moment (seconds on the scene's own clock) and for how
// long all told on screen. `lens` is how long each plate appearance lasts (seconds), `sum` all of them, `withCards` the same with a title card before each.
// Set window.__only = [indices] first to look at just those.
async () => { const T0=Date.now(); while(!document.getElementById('load').classList.contains('off')) if(Date.now()-T0>30000) return 'LOADFAIL'; else await new Promise(r=>setTimeout(r,100));
 const seek=document.getElementById('seek'), game=window.__dbg.game, V=window.__dbg.camera.position.constructor, out=[], ids=window.__only??game.key; let sum=0; const lens=[]; const raf=()=>new Promise(r=>requestAnimationFrame(r));
 if(document.getElementById('play').textContent!=='▶') document.getElementById('play').click();
 for(const id of ids){ const pa=game.pas[id]; window.__dbg.load(pa); const d=window.__dbg, ab=d.ab, cam=d.camera; sum+=ab.total; lens.push([id,+ab.total.toFixed(1)]); const runs={};
  for(let T=.2;T<ab.total;T+=.15){ seek.value=T/ab.total; seek.dispatchEvent(new Event('input')); await raf(); await raf(); const TT=+seek.value*ab.total, {scene:s,t,replay}=ab.at(TT), v=s.view(t,replay); 
   const subj= v==='base'||v==='home'?s.star(t).p : v==='field'?s.fielder : v==='fly'?null : s.batter; if(!subj) continue; cam.updateMatrixWorld();
   const pts=['Hips','Neck','Head'].map(b=>subj.bonePos(b,new V())); let hid=0, by='';
   for(const p of s.players){ if(p===subj||!p.root.visible) continue; const a=p.bonePos('Hips',new V()), b=p.bonePos('Head',new V()), f=a.clone().setY(.2); 
     let h=0; for(const q of pts){ const L=q.distanceTo(cam.position), dir=q.clone().sub(cam.position).normalize(); for(let k=0;k<=8;k++){ const o=f.clone().lerp(b,k/8), z=o.clone().sub(cam.position).dot(dir); if(z>1&&z<L-.5&&o.distanceTo(cam.position.clone().addScaledVector(dir,z))<.24){h++;break;} } } if(h>hid){hid=h;by=p.name||'主審';} }
   const n=pts[1].clone().project(cam), off=Math.abs(n.x)>.95||Math.abs(n.y)>.95; const k=hid>=2?v+' 被擋 '+by:off?v+' 出鏡':''; if(k){ const e=runs[k]??=[+t.toFixed(1),0]; e[1]=+(e[1]+.15).toFixed(2); } }
  out.push([id,pa.batter,runs]); }
 return {sum:+sum.toFixed(0),withCards:+(sum+ids.length*2.1).toFixed(0),lens,out}; }
