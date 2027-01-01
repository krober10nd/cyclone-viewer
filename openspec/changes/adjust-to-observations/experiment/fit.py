"""Trial on real buoys: Hurricane Dorian, 2019. Run from the top of the repository. Needs numpy.

ADCIRC symmetric vortex (src/nws08.F90, limited shape parameter), one weighted fit over the whole period."""
import csv,datetime as dt,sys,numpy as np
KT=1852/3600;R=6378206.4;D=np.pi/180;PB=101300.;RHO=1.293;O2T=.8928;BL=.9
T=list(csv.DictReader(open('data/observations/dorian-2019-track.csv')));ts=lambda s:dt.datetime.fromisoformat(s)
t0=ts(T[0]['datetime_utc']);tf=np.array([(ts(r['datetime_utc'])-t0).total_seconds()/3600 for r in T]);n=len(tf);c=lambda k:np.array([float(r[k]) for r in T])
base=(c('latitude'),c('longitude'),c('maximum_sustained_wind_kt')*KT,c('minimum_pressure_hpa')*100,c('radius_of_maximum_winds_nm')*1852.)
O=list(csv.DictReader(open('data/observations/dorian-2019-buoys.csv')));S=sorted({r['station'] for r in O});HF=1.08 # 5 m to 10 m, near-neutral
f=lambda v:np.nan if v=='' else float(v)
st=np.array([S.index(r['station']) for r in O]);ot=np.array([(ts(r['datetime_utc'])-t0).total_seconds()/3600 for r in O]);ola=np.array([f(r['latitude']) for r in O]);olo=np.array([f(r['longitude']) for r in O])
wd=np.array([f(r['wind_from_direction_deg']) for r in O])*D;ws=np.array([f(r['wind_speed_mps']) for r in O])*HF;p=np.array([f(r['sea_level_pressure_hpa']) for r in O])
# a repeated wind record while the pressure moves on: 41037 at 05:08
for k in range(1,len(O)):
    if st[k]==st[k-1] and O[k]['wind_speed_mps']==O[k-1]['wind_speed_mps'] and O[k]['gust_mps']==O[k-1]['gust_mps'] and O[k]['wind_from_direction_deg']==O[k-1]['wind_from_direction_deg']: ws[k]=np.nan
u=-ws*np.sin(wd);v=-ws*np.cos(wd);keep=ot<=36.2
def track(x,b=base):
    la,lo,V,pc,rm=b;return la+x[1]*1000/R/D,lo+x[0]*1000/R/D/np.cos(la*D),V*np.exp(x[2]),PB-(PB-pc)*np.exp(x[3]),rm*np.exp(x[4])
def vortex(tr,t,sla,slo):
    la,lo,V,pc,rm=tr;h=np.diff(tf)*3600;tv=np.diff(la)*D*R/h;tu=np.diff(lo)*D*R*np.cos(.5*(la[1:]+la[:-1])*D)/h;tu=np.r_[tu[0],tu];tv=np.r_[tv[0],tv]
    la,lo,V,pc,rm,tu,tv=(np.interp(t,tf,y) for y in(la,lo,V,pc,rm,tu,tv));dp=np.maximum(PB-pc,100);sp=np.maximum(V-np.hypot(tu,tv),1)/BL;B=np.clip(RHO*np.e*sp**2/dp,1,2.5)
    dx=(slo-lo)*D;dy=(sla-la)*D;th=np.arctan2(dy,dx);hh=np.sin(dy/2)**2+np.cos(la*D)*np.cos(sla*D)*np.sin(dx/2)**2;r=np.maximum(2*R*np.arcsin(np.sqrt(hh)),1);f=2*7.29212e-5*np.sin(sla*D);a=(rm/r)**B
    vr=(np.sqrt(a*np.exp(1-a)*sp**2+.25*r*r*f*f)-.5*r*abs(f))*BL;s=abs(vr)/sp
    return (-vr*np.sin(th)+s*tu)*O2T,(vr*np.cos(th)+s*tv)*O2T,(pc+dp*np.exp(-a))/100,r/1000,B
SD=np.array([20,20,.10,.10,.35]);L=12.;C=np.exp(-.5*((tf[:,None]-tf)/L)**2)+1e-6*np.eye(n);LC=np.linalg.cholesky(C);X=lambda z:SD[:,None]*(z.reshape(5,n)@LC.T)
def data(stations,use='pw'):
    m=keep&np.isin(st,stations);a=[np.flatnonzero(m&~np.isnan(p)) if 'p' in use else np.zeros(0,int),np.flatnonzero(m&~np.isnan(ws)&~np.isnan(wd)) if 'w' in use else np.zeros(0,int)];return a
def fit(stations,use='pw',b=base,tau=6,spp=1.,rounds=8):
    ip,iw=data(stations,use);sw=np.maximum(2.5,.1*ws[iw]);y=np.r_[p[ip]/spp,u[iw]/sw,v[iw]/sw];grp=np.r_[st[ip],10+st[iw],10+st[iw]]
    def H(z):
        U,V,P,_,_=vortex(track(X(z),b),ot,ola,olo);return np.r_[P[ip]/spp,U[iw]/sw,V[iw]/sw]
    w=np.full(y.size,1/tau);z=np.zeros(5*n);I=np.eye(5*n)
    for k in range(rounds):
        lam=1e-3;cost=lambda z:.5*z@z+.5*np.sum(w*(y-H(z))**2);cc=cost(z)
        for it in range(10):
            h=H(z);J=np.stack([(H(z+1e-4*e)-h)/1e-4 for e in I],1);A=J.T@(w[:,None]*J)+I;g=J.T@(w*(y-h))-z
            while lam<1e7:
                d=np.linalg.solve(A+lam*np.diag(np.diag(A)),g);c2=cost(z+d)
                if c2<cc:break
                lam*=10
            else:break
            z=z+d;lam=max(lam/10,1e-6);dn=cc-c2<1e-4*cc;cc=c2
            if dn:break
        r2=(y-H(z))**2;w=np.array([1/(tau*max(1,r2[grp==q].mean())) for q in grp])
    Ub=np.kron(np.diag(SD),LC);return X(z),np.sqrt(np.diag(Ub@np.linalg.inv(A)@Ub.T)).reshape(5,n),{int(q):round(float(r2[grp==q].mean()),1) for q in np.unique(grp)}
def score(x,stations,b=base):
    ip,iw=data(stations);U,V,P,_,_=vortex(track(x,b),ot,ola,olo);q=lambda e:float(np.sqrt(np.mean(e**2)));return q(P[ip]-p[ip]),q(np.hypot(U,V)[iw]-ws[iw]),float(np.mean((np.hypot(U,V)-ws)[iw]))
if __name__=='__main__':
    Z=np.zeros((5,n));U,V,P,r,B=vortex(track(Z),ot,ola,olo)
    print('best track against each buoy: closest km, lowest pressure seen/modelled, strongest wind (10 m) seen/modelled, rms pressure, rms wind, wind bias')
    for s,nm in enumerate(S):
        m=keep&(st==s);a=score(Z,[s]);print(nm,round(r[m].min()),'|',np.nanmin(p[m]),round(P[m].min(),1),'|',round(np.nanmax(ws[m]),1),round(np.hypot(U,V)[m].max(),1),'| %.1f hPa %.1f m/s %+.1f'%a)
    print('B along track',np.round(B[::10][:4],2))
    for use in('pw','p'):
        print('--- each buoy left out, fitted to the other four, using',use);Q=[]
        for s in range(5):
            x,sd,_=fit([q for q in range(5) if q!=s],use);a,b_=score(Z,[s]),score(x,[s]);Q.append((a[0],b_[0],a[1],b_[1]));print(S[s],'pressure %.1f -> %.1f hPa, wind %.1f -> %.1f m/s'%Q[-1])
        print('rms of all: pressure %.1f -> %.1f, wind %.1f -> %.1f'%tuple(np.sqrt(np.mean(np.square(Q),0))))
    x,sd,w=fit(range(5));tr=track(x);print('--- fitted to all five; station misfit factors',w)
    for i in range(1,8):print(T[i]['datetime_utc'][5:13],'shift E %.0f N %.0f km (sd %.0f) | wind %.0f -> %.0f kt (%.0f) | pressure %.0f -> %.0f | rmw %.0f -> %.0f nm (%.0f)'%(x[0,i],x[1,i],sd[0,i],base[2][i]/KT,tr[2][i]/KT,tr[2][i]*sd[2,i]/KT,base[3][i]/100,tr[3][i]/100,base[4][i]/1852,tr[4][i]/1852,tr[4][i]*sd[4,i]/1852))
