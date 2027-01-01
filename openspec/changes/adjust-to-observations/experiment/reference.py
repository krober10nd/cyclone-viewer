"""Writes tests/reference/adjustment.json with the trial code, which shares nothing with the library.

Run from the top of the repository. Needs numpy.
"""
import json,os,sys
sys.path.insert(0,os.path.dirname(__file__))
import numpy as np,fit
fit.ws*=np.log(1e4)/np.log(5e3)/fit.HF # the library's factor from 5 m to 10 m, in place of 1.08
fit.u,fit.v=-fit.ws*np.sin(fit.wd),-fit.ws*np.cos(fit.wd);fit.keep[:]=True
x,sd,w=fit.fit(range(5),rounds=60);la,lo,V,pc,rm=fit.track(x)
json.dump({'source':'experiment/reference.py: Dorian 2019, all five buoys at any distance',
 'fixes':[{'latitudeDeg':la[i],'longitudeDeg':lo[i],'maxWindMps':V[i],'centralPressureHpa':pc[i]/100,'maxWindRadiusM':rm[i],'maxWindUncertaintyMps':V[i]*sd[2,i],'maxWindRadiusUncertaintyM':rm[i]*sd[4,i]} for i in range(fit.n)]},open('tests/reference/adjustment.json','w'),indent=1)
print(w)
