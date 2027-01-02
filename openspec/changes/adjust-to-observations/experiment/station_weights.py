"""The same test, with each station weighted by its own misfit. Run after reading twin.py."""
import numpy as np,time
from twin import *
def solveR(y,g,use,w,z0=None,it=10):
    z=np.zeros(5*n) if z0 is None else z0.copy();lam=1e-3
    cost=lambda z:.5*z@z+.5*np.sum(w*(y-H(z,g,use))**2)
    c=cost(z)
    for k in range(it):
        h=H(z,g,use);J=np.stack([(H(z+1e-4*e,g,use)-h)/1e-4 for e in np.eye(5*n)],1);r=y-h
        A=J.T@(w[:,None]*J)+np.eye(5*n);b=J.T@(w*r)-z
        while lam<1e6:
            d=np.linalg.solve(A+lam*np.diag(np.diag(A)),b);c2=cost(z+d)
            if c2<c:break
            lam*=10
        else:break
        z=z+d;lam=max(lam/10,1e-6);dn=(c-c2)<1e-4*c;c=c2
        if dn:break
    return z,np.linalg.inv(A)
def grouped(y,g,ns,tau):
    """station weights from each station's own misfit (pressure, wind separately); tau: readings per independent one"""
    nh=len(hrs);grp=np.r_[np.repeat(np.arange(ns),nh),np.tile(np.repeat(np.arange(ns,2*ns),nh),2)]
    w=np.full(y.size,1/tau);z=None
    for k in range(8):
        z,P=solveR(y,g,'pw',w,z);r2=(y-H(z,g,'pw'))**2
        s=np.array([max(1,r2[grp==q].mean()) for q in range(2*ns)]);w=1/(tau*s[grp])
    return z,P,s
def run2(name,N=60,variant=False,bad=None,tau=1,st=S,seed=1):
    rng=np.random.default_rng(seed);g=obsgrid(st);gw=obsgrid(W);Ea=[];Zs=[];wa=[];pa=[];ss=[];Lf=4;t0_=time.time()
    for m in range(N):
        zt=rng.standard_normal(5*n);tr=track(toX(zt));u,v,p=vortex(tr,*g,variant=variant)
        u=u+rng.normal(0,sw,u.size);v=v+rng.normal(0,sw,u.size);p=p+rng.normal(0,sp,p.size)
        if bad is not None:
            q=slice(bad*len(hrs),(bad+1)*len(hrs));u[q]*=.5;v[q]*=.5;p[q]+=6
        z,P,s=grouped(np.r_[p/sp,u/sw,v/sw],g,len(st),tau);ss.append(s)
        xt,xa=toX(zt),toX(z);U=np.kron(np.diag(SD),LC);sd=np.sqrt(np.diag(U@P@U.T)).reshape(5,n)
        Ea.append((xa-xt)[:,Lf]);Zs.append(((xa-xt)/sd)[:,Lf])
        a=vortex(tr,*gw,variant=variant);b=vortex(track(xa),*gw);wa.append(np.hypot(*b[:2])-np.hypot(*a[:2]));pa.append(b[2]-a[2])
    q=lambda e:np.sqrt(np.mean(np.square(e),0));a=q(Ea);ms=np.median(ss,0)
    print(f"{name:40s} pos {np.hypot(a[0],a[1]):4.1f} km Vmax {100*a[2]:4.1f}% def {100*a[3]:4.1f}% RMW {100*a[4]:4.1f}% | withheld {q(np.ravel(wa)):.2f} m/s {q(np.ravel(pa)):.2f} hPa | error/stated {q(np.ravel(Zs)):.2f} | variance factor st0 p {ms[0]:.1f} w {ms[len(st)]:.1f}, others max {max(np.r_[ms[1:len(st)],ms[len(st)+1:]]):.1f} | {(time.time()-t0_)/N*1e3:.0f} ms",flush=True)
for tau in(1,6):
    print('readings per independent one',tau)
    run2('clean',tau=tau);run2('one bad station',bad=0,tau=tau);run2('asymmetric truth',variant=True,tau=tau);run2('asymmetric + bad station',variant=True,bad=0,tau=tau)
run2('3 stations, one bad',st=S[[0,4,7]],bad=0,tau=6)
