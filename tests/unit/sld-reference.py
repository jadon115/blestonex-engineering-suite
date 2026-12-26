# Independent check of the SLD numbers in sld.test.js: complex power and phasors, nothing taken from the app.
# python3 tests/unit/sld-reference.py
import cmath, math
U=400/math.sqrt(3); V1=230
def ph3(kw,pf,eff):               # shaft kW -> complex line current, from power per phase
    s=complex(kw/eff/3*1e3, kw/eff/3*1e3*math.tan(math.acos(pf))); return (s/(U)).conjugate()
def one(kw,pf): s=complex(kw*1e3,kw*1e3*math.tan(math.acos(pf))); return (s/V1).conjugate()
def z(rho,mm2,runs,L): return complex(rho/mm2,0.08)/runs*L/1000
def drop3(i,zz): return 100*(zz*i).real/U
def drop1(i,zz): return 100*2*(zz*i).real/V1
m45=ph3(45,.85,.939); m75=ph3(7.5,.83,.89); m4=ph3(4,.82,.87); m30=ph3(30,.86,.92)
# drives take 80 A, their active power is the motor's
def drive(i,a): p=i.real; return complex(p,-math.sqrt(a*a-p*p))
d45=drive(m45,80)
mcc=2*d45+m75+m4
e1=one(2,.95); x1=one(3,.95); s=2.2e3; ac=complex(s*.9,-s*math.sqrt(1-.81))/V1
db=[e1,.5*x1,ac]
mdb=[mcc+i for i in db]
print('m45',abs(m45),'m75',abs(m75),'m4',abs(m4),'m30',abs(m30),'e1',abs(e1),'x1',abs(x1),'ac',abs(ac))
print('mcc',abs(mcc),'db',[abs(i) for i in db],'mdb',[abs(i) for i in mdb])
P=sum((i.real*u) for i,u in [(mcc*3,U),(sum(db),V1)])/1e3; Q=-sum((i.imag*u) for i,u in [(mcc*3,U),(sum(db),V1)])/1e3
print('P',P,'Q',Q,'S',math.hypot(P,Q))
top=max(mdb,key=abs)
vT=drop3(top,z(23.7,240,3,20)); vG=drop3(top,z(23.7,240,1,30)); up=max(vT,vG)
vMCC=up+drop3(mcc,z(23.7,185,1,40)); vDB=up+drop3(max(db,key=abs),z(23.7,16,1,30))
print('src',vT,vG,'mcc',vMCC,'db',vDB)
print('M3',vMCC+drop3(m45,z(23.7,35,1,95)),'M4',vMCC+drop3(m75,z(23.7,4,1,60)),'M9',up+drop3(m30,z(23.7,25,1,55)))
print('E1',vDB+drop1(e1,z(23.7,4,1,70)),'X1',vDB+drop1(x1,z(23.7,2.5,1,25)))
In=500e3/3/U; print('T',In,'load%',100*abs(top)/In,'Isc',In/.04/1e3,'G',250e3/3/U,100*abs(top)/(250e3/3/U),'GkW',100*P/200)
print('sum page', 35, 'Al 2x(4x120) 100m 300A pf.8:', drop3(cmath.rect(300,-math.acos(.8)),z(37.6,120,2,100)))
