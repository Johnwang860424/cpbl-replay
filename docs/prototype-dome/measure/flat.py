from cam import *
from PIL import Image
from scipy.ndimage import map_coordinates
c1,c2=np.load('c1.npy'),np.load('c2.npy')
def rim(x,z): return (np.abs(x)/85)**2.4+(np.abs(z+16)/116)**2.4
def roof(x,z): return 74.5-13*((z+16)/115)**2-35*(x/83)**2
def flat(c,f,out,k=5):
    im=np.asarray(Image.open(f)).astype(float); X,Z=np.meshgrid(np.arange(-88,88,1/k),np.arange(-134,102,1/k)); q=proj(c,np.c_[X.ravel(),roof(X,Z).ravel(),Z.ravel()])
    o=np.stack([map_coordinates(im[...,i],[q[:,1],q[:,0]],order=1,cval=0).reshape(X.shape) for i in range(3)],-1)
    o[rim(X,Z)>1.05]*=.3; o=np.clip(o*1.6,0,255).astype(np.uint8)
    for m in range(-80,81,20): o[:,int((m+88)*k)]=(255,0,255)
    for m in range(-120,101,20): o[int((m+134)*k)]=(255,0,255)
    Image.fromarray(o).save(out)
flat(c2,'ref/big02.jpg','flat2.jpg'); flat(c1,'ref/big01.jpg','flat1.jpg')
def pr(name,c,u,y):
    d=ray(c,u); s=(y-c[1])/d[:,1]; print(name,(c[:3]+d*s[:,None]).round(1).tolist())
pr('upper2 lip y34',c1,[(200,639),(339,645),(521,660),(650,672)],34)
T=lambda u2,u1:(lambda d2,d1:(lambda s:(c2[:3]+d2*s[0]+c1[:3]+d1*s[1])/2)(np.linalg.lstsq(np.c_[d2,-d1],c1[:3]-c2[:3],rcond=None)[0]))(ray(c2,u2)[0],ray(c1,u1)[0])
print('blue col base pole',T((880,1101),(1710,1033.7)).round(1)); print('midOF back top at L end',T((1196,944),(2088,911)).round(1)); print('lowOF top L',T((1020,1078),(1885,1023)).round(1)); print('eye deck back',T((1702,943),(2598,928)).round(1)); print('eye deck front',T((1690,1037),(2556,1020)).round(1))
