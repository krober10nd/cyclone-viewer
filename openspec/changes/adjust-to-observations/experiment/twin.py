"""Synthetic test of adjusting a track to station observations.

The vortex follows ADCIRC src/nws08.F90 (symmetric Holland, limited B, 1-minute input winds).
All observations are made up. Needs numpy and a copy of OceanMeshStudio.
Run from the top of the repository: OCEANMESHSTUDIO=/path/to/OceanMeshStudio python twin.py
"""
import os,sys,importlib.util,numpy as np,time
spec=importlib.util.spec_from_file_location('w',os.environ['OCEANMESHSTUDIO']+'/oceanmeshstudio/wind.py');w=importlib.util.module_from_spec(spec);sys.modules['w']=w;spec.loader.exec_module(w)
T=w.read_best_track('data/bal142024.dat.txt')
i0=[k for k,t in enumerate(T.times) if t.strftime('%m%d%H')>='100900' and t.strftime('%m%d%H')<='101018']
t0=T.times[i0[0]];tf=np.array([(T.times[k]-t0).total_seconds()/3600 for k in i0]);n=len(tf)
base=dict(lat=T.lat[i0],lon=T.lon[i0],v=T.vmax_kt[i0]*.51444444,pc=T.pc_mb[i0]*100,rm=T.rmax_nm[i0]*1852.)
R=6378206.4;D=np.pi/180;PB=101300.;RHO=1.293;O2T=.8928;BL=.9
def track(x):  # x: (5,n) east km, north km, ln vmax, ln deficit, ln rmw
    la=base['lat']+x[1]*1000/R/D; lo=base['lon']+x[0]*1000/R/D/np.cos(base['lat']*D)
    return la,lo,base['v']*np.exp(x[2]),PB-(PB-base['pc'])*np.exp(x[3]),base['rm']*np.exp(x[4])
def vortex(tr,t,sla,slo,variant=False):
    la,lo,v,pc,rm=tr;dt=np.diff(tf)*3600
    tv=np.diff(la)*D*R/dt;tu=np.diff(lo)*D*R*np.cos(.5*(la[1:]+la[:-1])*D)/dt
    tu=np.r_[tu[0],tu];tv=np.r_[tv[0],tv]
    I=lambda y:np.interp(t,tf,y)
    la,lo,v,pc,rm,tu,tv=map(I,(la,lo,v,pc,rm,tu,tv))
    dp=np.maximum(PB-pc,100);sp=np.maximum(v-np.hypot(tu,tv),1)/BL
    B=np.clip(RHO*np.e*sp**2/dp,1,2.5)
    if variant: B=np.clip(B*.8,1,2.5)
    dx=(slo-lo)*D;dy=(sla-la)*D;th=np.arctan2(dy,dx)
    h=np.sin(dy/2)**2+np.cos(la*D)*np.cos(sla*D)*np.sin(dx/2)**2;r=np.maximum(2*R*np.arcsin(np.sqrt(h)),1.)
    f=2*7.29212e-5*np.sin(sla*D);a=(rm/r)**B
    p=pc+dp*np.exp(-a);vr=(np.sqrt(a*np.exp(1-a)*sp**2+.25*r*r*f*f)-.5*r*abs(f))*BL
    ang=(20*D if variant else 0)
    if variant: vr=vr*(1+.15*np.cos(th-.6))      # wind asymmetry the model does not have
    s=abs(vr)/sp
    return (-vr*np.sin(th+ang)+s*tu)*O2T,(vr*np.cos(th+ang)+s*tv)*O2T,p/100
S=np.array([(27.3,-82.6),(27.8,-82.6),(28.0,-82.8),(26.6,-81.9),(26.1,-81.8),(28.4,-80.6),(27.5,-80.3),(29.1,-83.0),(28.5,-81.4),(27.0,-84.0),(26.0,-85.6),(28.5,-84.5)])
W=np.array([(27.0,-82.4),(28.2,-81.9),(27.9,-80.5),(26.9,-83.3)]) # withheld
hrs=np.arange(0,tf[-1]+.1,1.)
def obsgrid(st):
    return np.tile(hrs,len(st)),np.repeat(st[:,0],len(hrs)),np.repeat(st[:,1],len(hrs))
SD=np.array([20,20,.10,.10,.35]);L=12.
C=np.exp(-.5*((tf[:,None]-tf)/L)**2)+1e-6*np.eye(n);LC=np.linalg.cholesky(C)
toX=lambda z:SD[:,None]*(z.reshape(5,n)@LC.T)
sp,sw=1.0,2.5
def H(z,g,use):
    u,v,p=vortex(track(toX(z)),*g);o=[]
    if 'p' in use:o.append(p/sp)
    if 'w' in use:o+= [u/sw,v/sw]
    return np.concatenate(o)
def solve(y,g,use,huber=False,it=12):
    z=np.zeros(5*n);J=None;lam=1e-3
    def wts(r):return np.minimum(1,2.0/np.maximum(abs(r),1e-9)) if huber else np.ones_like(r)
    def cost(z):
        r=y-H(z,g,use);a=abs(r);return .5*z@z+(np.where(a<2,.5*a*a,2*a-2).sum() if huber else .5*r@r)
    c=cost(z)
    for k in range(it):
        h=H(z,g,use);J=np.stack([(H(z+1e-4*e,g,use)-h)/1e-4 for e in np.eye(5*n)],1);r=y-h;wt=wts(r)
        A=J.T@(wt[:,None]*J)+np.eye(5*n);b=J.T@(wt*r)-z
        while lam<1e6:
            d=np.linalg.solve(A+lam*np.diag(np.diag(A)),b);c2=cost(z+d)
            if c2<c: break
            lam*=10
        else: break
        z=z+d;lam=max(lam/10,1e-6);done=(c-c2)<1e-4*c;c=c2
        if done:break
    return z,np.linalg.inv(A),k+1
def run(name,st,use,N=60,variant=False,bad=None,huber=False,seed=1,thin=1):
    rng=np.random.default_rng(seed);g=obsgrid(st);gw=obsgrid(W);Ea=[];Eb=[];Z=[];wb=[];wa=[];pb=[];pa=[];its=[];t=time.time()
    Lf=int(np.argmin(abs(tf-24)))  # fix at 10-10 00Z, landfall
    for m in range(N):
        zt=rng.standard_normal(5*n);tr=track(toX(zt));u,v,p=vortex(tr,*g,variant=variant)
        u=u+rng.normal(0,sw,u.size);v=v+rng.normal(0,sw,u.size);p=p+rng.normal(0,sp,p.size)
        if bad is not None:
            q=slice(bad*len(hrs),(bad+1)*len(hrs));u[q]*=.5;v[q]*=.5;p[q]+=6
        y=[]
        if 'p' in use:y.append(p/sp)
        if 'w' in use:y+=[u/sw,v/sw]
        z,P,k=solve(np.concatenate(y),g,use,huber);its.append(k)
        xt,xa=toX(zt),toX(z);Ub=np.kron(np.diag(SD),LC);s=np.sqrt(np.diag(Ub@P@Ub.T)).reshape(5,n)
        Eb.append(xt[:,Lf]);Ea.append((xa-xt)[:,Lf]);Z.append(((xa-xt)/s)[:,Lf])
        tu,tv,tp=vortex(tr,*gw,variant=variant);bu,bv,bp=vortex(track(np.zeros((5,n))),*gw);au,av,ap=vortex(track(xa),*gw)
        ts=np.hypot(tu,tv);wb.append(np.hypot(bu,bv)-ts);wa.append(np.hypot(au,av)-ts);pb.append(bp-tp);pa.append(ap-tp)
    q=lambda e:np.sqrt(np.mean(np.square(e),0));b,a=q(Eb),q(Ea)
    pos=lambda e:np.hypot(e[0],e[1])
    print(f"{name:34s} pos {pos(b):5.1f}->{pos(a):5.1f} km | Vmax {100*b[2]:4.1f}->{100*a[2]:4.1f}% | deficit {100*b[3]:4.1f}->{100*a[3]:4.1f}% | RMW {100*b[4]:4.1f}->{100*a[4]:4.1f}% | withheld wind {q(np.ravel(wb)):.2f}->{q(np.ravel(wa)):.2f} m/s, press {q(np.ravel(pb)):.2f}->{q(np.ravel(pa)):.2f} hPa | error/stated sd {q(np.ravel(Z)):.2f} | it {np.mean(its):.1f}, {(time.time()-t)/N*1e3:.0f} ms",flush=True)
if __name__=='__main__':
    print('fixes',n,[str(T.times[k])[5:13] for k in i0],'obs times',len(hrs))
    run('12 st, pressure+wind',S,'pw');run('12 st, pressure only',S,'p');run('12 st, wind only',S,'w')
    run('3 st, pressure+wind',S[[0,4,7]],'pw');run('1 st near landfall',S[[0]],'pw');run('3 st far (>150 km)',S[[7,10,5]],'pw')
    run('12 st, truth has asymmetry',S,'pw',variant=True);run('12 st, asymmetry, robust',S,'pw',variant=True,huber=True)
    run('12 st, one bad station',S,'pw',bad=0);run('12 st, one bad, robust',S,'pw',bad=0,huber=True)
