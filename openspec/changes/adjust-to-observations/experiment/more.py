import os,sys
sys.path.insert(0,os.path.dirname(__file__))
from fit import *
import fit
rng=np.random.default_rng(3)
# 1. start from a track made wrong on purpose, and see whether the real buoys bring it back
E=[];F=[];Lf=slice(2,7)
for k in range(40):
    e=X(rng.standard_normal(5*n));la,lo,V,pc,rm=track(e);b=(la,lo,V,pc,rm)
    x,sd,_=fit.fit(range(5),b=b);t=track(x,b)
    km=lambda a:np.hypot((a[0]-base[0])*D*R/1000,(a[1]-base[1])*D*R*np.cos(base[0]*D)/1000)[Lf]
    E.append([km(b),abs(np.log(pc/base[3]))[Lf]*0+abs(pc-base[3])[Lf]/100]);F.append([km(t),abs(t[3]-base[3])[Lf]/100])
q=lambda a:np.sqrt(np.mean(np.square(a),(0,2)));print('errors added on purpose, rms against the best track 12Z 5th to 12Z 6th: position %.0f -> %.0f km, central pressure %.1f -> %.1f hPa'%(q(E)[0],q(F)[0],q(E)[1],q(F)[1]))
# 2. why does the wind fall? hold it at the best track and refit, and try the reverse
for label,s in(('wind free',.10),('wind held',.001)):
    fit.SD[2]=s;Q=[]
    for k in range(5):
        x,_,_=fit.fit([j for j in range(5) if j!=k]);Q.append(score(x,[k])[:2])
    x,_,_=fit.fit(range(5));B=vortex(track(x),ot,ola,olo)[4];i=4;tr=track(x)
    print(label,'| left-out pressure %.1f hPa wind %.1f m/s'%tuple(np.sqrt(np.mean(np.square(Q),0))),'| 6 Sep 00Z wind %.0f kt, rmw %.0f nm, B %.2f'%(tr[2][i]/KT,tr[4][i]/1852,np.interp(24,ot[st==0],B[st==0])))
fit.SD[2]=.10
# 3. the strongest buoy winds as 1-minute winds at 10 m
for s,nm in enumerate(S):print(nm,'strongest 8-minute wind, as 1-minute at 10 m: %.0f kt; gust %.0f kt'%(np.nanmax(ws[keep&(st==s)])/O2T/KT,max(f(r['gust_mps']) for r in O if r['station']==nm and r['gust_mps'])/KT))
