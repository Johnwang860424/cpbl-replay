import numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as R
W,H=3840,2560
B=27.432/np.sqrt(2); P=102.11/np.sqrt(2)
# x right, y up, z toward home/back (three.js, centre field -z)
PTS=[((0,.1,-2*B),(1852,1269)),((-B,.1,-B),(1314.5,1353.6)),((B,.1,-B),(2392.7,1365.5)),((0,.25,-18.44),(1847,1358)),
((-1.587,0,.698),(1794.5,1561.8)),((-1.587,0,-1.13),(1797,1536.4)),((1.587,0,.698),(1936.4,1561.8)),((1.587,0,-1.13),(1932.7,1536.4)),
((-P,3.5,-P),(890,1143)),((P,3.5,-P),(2803,1168)),((0,3.5,-121.92),(1850,1094)),((0,0,-121.92),(1850,1126.5))]
def proj(p,X):
    f=p[6]; c=p[:3]; r=R.from_rotvec(p[3:6]); v=r.apply(np.atleast_2d(X)-c)  # camera: x right,y up,-z fwd
    rho=np.hypot(v[:,0],v[:,1])+1e-12; th=np.arctan2(rho,-v[:,2]); k=2*f*np.sin(th/2)
    return np.c_[W/2+k*v[:,0]/rho, H/2-k*v[:,1]/rho]
def ray(p,uv):
    uv=np.atleast_2d(uv); a=uv[:,0]-W/2; b=H/2-uv[:,1]; k=np.hypot(a,b)+1e-12; th=2*np.arcsin(k/2/p[6]); s=np.sin(th)
    return R.from_rotvec(p[3:6]).inv().apply(np.c_[s*a/k,s*b/k,-np.cos(th)])
def solve(pts=PTS,f=1600,x0=(0,15,45,-.2,0,0),free=True):
    X=np.array([a for a,_ in pts],float); U=np.array([b for _,b in pts],float)
    g=lambda q:(proj(np.r_[q,f] if not free else q,X)-U).ravel()
    s=least_squares(g,np.r_[x0,f] if free else np.array(x0,float),x_scale=[10,10,10,.1,.1,.1]+([1000] if free else []))
    p=s.x if free else np.r_[s.x,f]; return p,(proj(p,X)-U)
if __name__=='__main__':
    np.set_printoptions(precision=2,suppress=True)
    for fr in (False,True):
        p,e=solve(free=fr); print('pos',p[:3],'rot',np.degrees(p[3:6]),'f',p[6]); print(e.T,'rms',np.sqrt((e**2).mean()))
