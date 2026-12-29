from flat import *
from scipy.ndimage import rotate,uniform_filter
k=5; im=np.asarray(Image.open('flat2.jpg').convert('L')).astype(float)
# window x -30..30, z -120..-60, centred (0,-90): column sums at each angle, strongest periodicity
cx,cz=int(88*k),int((134-90)*k); w=im[cz-150:cz+150,cx-150:cx+150]; w=np.clip(w-uniform_filter(w,41),-60,60)
best=[]
for a in np.arange(-70,71,1.):
    r=rotate(w,a,reshape=False,order=1)[45:-45,45:-45]; p=r.mean(0); f=np.abs(np.fft.rfft(p*np.hanning(len(p)),2048)); fr=np.fft.rfftfreq(2048,1/k); m=(fr>.08)&(fr<.4); i=np.argmax(np.where(m,f,0)); best.append((f[i],a,1/fr[i]))
for b in sorted(best,reverse=True)[:14]: print('strength %.0f angle %.0f spacing %.2f m'%b)
Image.open('flat2.jpg').crop((cx-160,cz-160,cx+160,cz+160)).resize((960,960),3).save('z.jpg')
