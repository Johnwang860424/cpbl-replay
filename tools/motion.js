// Paste into the page (dev server) to sample every scene of every plate appearance at 60 Hz and list jumps, overlaps and slips.
// Set window.__only = [indices] first to limit it (window.__lastOnly = true skips the lead-up pitches). Measures the hips, because the root can look smooth while the body jumps.
async () => { const t0=Date.now(); while(!document.getElementById('load').classList.contains('off')){ if(Date.now()-t0>40000) return 'LOADFAIL '+document.getElementById('loadText').textContent; await new Promise(r=>setTimeout(r,100)); }
 const d=window.__dbg, want=window.__only??[...document.querySelectorAll('#hits option')].map(o=>+o.value), out=[]; const started=Date.now(); const r2=x=>+x.toFixed(2);
 const Vec=d.camera.position.constructor; const B=27.432/Math.SQRT2, BS=[[0,-.22],[B,-B],[0,-2*B],[-B,-B]];
 for(const id of want){ const pa=d.game.pas[id]; d.load(pa); const ab=window.__dbg.ab; for(const p of (window.__lastOnly?[ab.last]:ab.scenes)){ const live=p.shots.filter(s=>!s.replay); const dt=1/60, n0=ab.scenes.indexOf(p)+1;
  const names=new Map(); p.players.forEach((q,i)=>names.set(q,(q===p.batter?'BAT ':p.movers.some(m=>m.p===q)?'RUN ':i<9?'F'+(i+1)+' ':q===p.ump?'UMP ':'MATE ')+q.name));
  const ev={}; const note=(k,n,t,v,bigger=true)=>{const K=k+' '+n; const e=ev[K]??={n:0,first:r2(t),v,at:r2(t)}; e.n++; if(bigger?v>e.v:v<e.v){e.v=v;e.at=r2(t);} };
  const feet={}; p.movers.forEach(m=>feet[m.p.name]=[0,1,2,3].map(()=>[9,0]));
  for(const s of live){ let prev=null, pb=null; for(let t=s.a;t<=s.b+1e-6;t+=dt){ p.update(t,d.camera); const now=new Map();
    for(const q of p.players){ if(!q.root.visible) continue; const h=q.bonePos('Hips',new Vec()), l=q.bonePos('LeftToeBase',new Vec()), r=q.bonePos('RightToeBase',new Vec()), rt=q.root.position.clone(), hd=q.root.rotation.y, lu=q.bonePos('LeftUpLeg',new Vec()), ru=q.bonePos('RightUpLeg',new Vec()), hh=q.bonePos('Head',new Vec()); now.set(q,{h,l,r,rt,hd,lu,ru,hh}); }
    if(prev) for(const [q,a] of now){ const o=prev.get(q); if(!o) continue; const n=names.get(q); const hs=Math.hypot(a.h.x-o.h.x,a.h.z-o.h.z)/dt, rs=Math.hypot(a.rt.x-o.rt.x,a.rt.z-o.rt.z)/dt;
      if(hs>9.5) note('hipFast',n,t,r2(hs)); if(rs>9.5) note('rootFast',n,t,r2(rs));
      let dh=Math.abs(Math.atan2(Math.sin(a.hd-o.hd),Math.cos(a.hd-o.hd))); if(dh/dt>12) note('spin rad/s',n,t,r2(dh/dt));
      if(o.vh!==undefined && Math.abs(hs-o.vh)>2.5) note('hipJerk',n,t,r2(Math.abs(hs-o.vh))); a.vh=hs;
      // body facing vs travel
      const sgn=q.mirror?-1:1; let ax=(a.lu.x-a.ru.x)*sgn, az=(a.lu.z-a.ru.z)*sgn; /* left - right; forward = up x? */ const fx=-az, fz=ax; const fl=Math.hypot(fx,fz)||1; const vx=(a.h.x-o.h.x)/dt, vz=(a.h.z-o.h.z)/dt;
      if(hs>2.5){ const c=(fx*vx+fz*vz)/(fl*hs); if(c<0.3) note('notFacing(cos)',n,t,r2(c),false); }
      // slide: both feet moving
      const f=(k)=>Math.hypot(a[k].x-o[k].x,a[k].z-o[k].z)/dt, lo=Math.min(a.l.y,a.r.y), low=a.l.y<a.r.y?'l':'r';
      if(lo<0.09){ const v=f(low); if(v>4) note('footSlide',n,t,r2(v)); } if(lo>0.45) note('offGround',n,t,r2(lo)); if(lo<-0.12) note('underGround',n,t,r2(lo),false);
      if(Math.abs(a.hh.y-o.hh.y)/dt>5) note('headJump',n,t,r2(Math.abs(a.hh.y-o.hh.y)/dt));
    }
    const L=[...now]; for(let i=0;i<L.length;i++)for(let j=i+1;j<L.length;j++){ const D=Math.hypot(L[i][1].h.x-L[j][1].h.x,L[i][1].h.z-L[j][1].h.z); if(D<0.6) note('overlap',names.get(L[i][0])+' x '+names.get(L[j][0]),t,r2(D),false); }
    for(const m of p.movers){ const a=now.get(m.p); if(!a) continue; BS.forEach(([x,z],k)=>{ for(const f of ['l','r']){ const D=Math.hypot(a[f].x-x,a[f].z-z); if(D<feet[m.p.name][k][0]) feet[m.p.name][k]=[r2(D),r2(t)]; } }); }
    const b=p.ballPos(t,new Vec()); if(pb){ const v=b.distanceTo(pb)/dt; if(v>(t<p.tContact+.05?48:58)) note('ballFast','ball',t,r2(v)); if(t>p.tRelease+.02 && t<(p.tReach??p.tContact)+0.02 && b.y<0) note('ballUnder','ball',t,r2(b.y),false);} pb=b.clone(); prev=now; } }
  const list=Object.entries(ev).map(([k,e])=>`${k} n${e.n} from${e.first} worst ${e.v}@${e.at}`).filter(x=>!x.startsWith('footSlide')&&!x.startsWith('rootFast')); if(list.length||p===ab.last) out.push({id,pitch:n0,b:pa.batter,res:pa.result,code:p.pitchEv.code,tc:r2(p.tContact),end:r2(p.tEnd),ev:list,feet:p===ab.last?p.movers.filter(m=>m.run).map(m=>`${m.p.name} ${m.leg.from}>${m.leg.to} ${feet[m.p.name].map((x,k)=>k===m.leg.to%4||(k>m.leg.from&&k<m.leg.to)?k+'='+x[0]:'').filter(Boolean)}`):undefined}); }
  if(Date.now()-started>40000){ out.push('STOPPED at '+id); break; } await new Promise(r=>setTimeout(r)); }
 return out; }
