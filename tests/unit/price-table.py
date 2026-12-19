# Independent price table, computed with Python Decimal (exact decimal maths), for tests/unit/pricing.test.js
from decimal import Decimal as D, ROUND_HALF_UP, ROUND_CEILING
import json
def q2(x): return x.quantize(D('0.01'), rounding=ROUND_HALF_UP)
def calc(c):
    st=c['settings']; it=c['item']; pr=it.get('price',{})
    cur=pr.get('currency','NGN')
    if pr.get('cost') is None: return None
    if cur=='NGN': fx=D(1); src='local'
    elif pr.get('rateOverride'): fx=D(str(pr['rateOverride']['rate'])); src='override'
    elif cur in c.get('rates',{}): fx=D(str(c['rates'][cur])); src='library'
    else: return None
    sup=it.get('supply',{}).get('supplier'); cat=it.get('category')
    if pr.get('landedFactor') is not None: lf=pr['landedFactor']
    elif sup and sup in st.get('landedBySupplier',{}): lf=st['landedBySupplier'][sup]
    elif cat in st.get('landedByCategory',{}): lf=st['landedByCategory'][cat]
    else: lf=st['defaultLandedFactor']
    if pr.get('markupPct') is not None: mu=pr['markupPct']
    elif cat in st.get('markupByCategory',{}): mu=st['markupByCategory'][cat]
    else: mu=st['defaultMarkupPct']
    landed=q2(D(str(pr['cost']))*fx*D(str(lf)))
    s=landed*(1+D(str(mu))/100)
    step=st.get('rounding',0)
    sell = q2(s) if not step else (s/D(step)).to_integral_value(rounding=ROUND_CEILING)*D(step)
    return {'fx':float(fx),'fxSource':src,'landedFactor':lf,'markupPct':mu,'landed':float(landed),'sell':float(q2(D(sell))),'margin':float((D(sell)-landed)/D(sell)) if sell>0 else None}
base={'rounding':1000,'defaultLandedFactor':1.35,'defaultMarkupPct':25,'landedByCategory':{'cable':1.0,'enclosure':1.15},'markupByCategory':{'plc':20},'landedBySupplier':{'Acme Ltd':1.25}}
R={'USD':1550.5,'EUR':1690.25,'GBP':1985,'CNY':215.4}
def S(**k): d=dict(base); d.update(k); return d
cases=[]
def add(name,item,settings=base,rates=R): cases.append({'name':name,'item':item,'settings':settings,'rates':rates})
add('NGN item, defaults',{'category':'misc','price':{'cost':10000,'currency':'NGN'}})
add('USD item, library rate',{'category':'misc','price':{'cost':120,'currency':'USD'}})
add('EUR item, library rate',{'category':'relay','price':{'cost':87.4,'currency':'EUR'}})
add('GBP item',{'category':'misc','price':{'cost':15.99,'currency':'GBP'}})
add('CNY item',{'category':'misc','price':{'cost':3.2,'currency':'CNY'}})
add('USD with fixed quote rate',{'category':'misc','price':{'cost':120,'currency':'USD','rateOverride':{'rate':1480,'date':'2026-11-01'}}})
add('Cable category landed 1.00',{'category':'cable','price':{'cost':2350,'currency':'NGN'}})
add('Enclosure category landed 1.15',{'category':'enclosure','price':{'cost':410,'currency':'EUR'}})
add('Supplier landed beats category',{'category':'cable','supply':{'supplier':'Acme Ltd'},'price':{'cost':100,'currency':'USD'}})
add('Item landed beats supplier',{'category':'cable','supply':{'supplier':'Acme Ltd'},'price':{'cost':100,'currency':'USD','landedFactor':1.6}})
add('PLC category markup 20',{'category':'plc','price':{'cost':1450,'currency':'EUR'}})
add('Item markup beats category',{'category':'plc','price':{'cost':1450,'currency':'EUR','markupPct':12.5}})
add('Zero markup',{'category':'misc','price':{'cost':999.99,'currency':'NGN','markupPct':0}})
add('Negative markup (clearance)',{'category':'misc','price':{'cost':50000,'currency':'NGN','markupPct':-10}})
add('Exact multiple of 1000 stays',{'category':'misc','price':{'cost':800,'currency':'NGN','landedFactor':1,'markupPct':25}})
add('0.01 above a multiple rounds up',{'category':'misc','price':{'cost':800.01,'currency':'NGN','landedFactor':1,'markupPct':25}})
add('0.0001 above a multiple rounds up',{'category':'misc','price':{'cost':800,'currency':'NGN','landedFactor':1,'markupPct':25.0000125}})
add('Rounding to 100',{'category':'misc','price':{'cost':47.3,'currency':'USD'}},S(rounding=100))
add('Rounding to 10',{'category':'misc','price':{'cost':47.3,'currency':'USD'}},S(rounding=10))
add('No rounding (kobo)',{'category':'misc','price':{'cost':47.3,'currency':'USD'}},S(rounding=0))
add('Kobo half-up on landed',{'category':'misc','price':{'cost':0.05,'currency':'NGN','landedFactor':1.35,'markupPct':10}},S(rounding=0))
add('Kobo half-up on sell',{'category':'misc','price':{'cost':1.1,'currency':'NGN','landedFactor':1.05,'markupPct':15}},S(rounding=0))
add('Large value',{'category':'misc','price':{'cost':185000,'currency':'EUR'}})
add('Small value',{'category':'misc','price':{'cost':0.35,'currency':'USD'}})
add('Fractional landed factor',{'category':'misc','price':{'cost':250,'currency':'USD','landedFactor':1.275}})
add('Fractional markup',{'category':'misc','price':{'cost':250,'currency':'USD','markupPct':17.75}})
add('Different defaults',{'category':'misc','price':{'cost':640,'currency':'GBP'}},S(defaultLandedFactor=1.4,defaultMarkupPct=30))
add('Zero cost',{'category':'misc','price':{'cost':0,'currency':'USD'}})
add('Landed below 1 still priced (warning)',{'category':'misc','price':{'cost':1000,'currency':'NGN','landedFactor':0.95}})
add('Override with odd rate',{'category':'misc','price':{'cost':33.33,'currency':'EUR','rateOverride':{'rate':1701.37,'date':'2026-12-01'}}})
for c in cases: c['expect']=calc(c)
assert len(cases)==30
print(json.dumps(cases,indent=1))
