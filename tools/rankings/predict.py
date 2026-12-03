"""Build a preliminary ILCA UK ladder purely from event results (no UKLA ladder needed)."""
import sys,os,re,collections;sys.path.insert(0,os.path.dirname(__file__));import events,ladder
YOUTH_GROUPS={'4':[('Youth Girl','F',17),('Youth Boy','M',17)],'6':[('Youth Woman','F',20),('Youth Man','M',18)],'7':[('Youth','*',20)]}
SENIOR_GROUPS={'6':[('Woman','F',999),('Man','M',999)],'7':[('Overall','*',999)]}
def sexof(s):
    s=(s or '').strip().lower()
    if s[:1] in ('f','w','g') : return 'F'
    if s[:1] in ('m','b'): return 'M'
    return ''
def ev_date(key):
    E=events.load(); e=E.get(key)
    if e and e['date']: return e['date']
    y,k,_=key; return {'NAT':f'{y}-07-25','INL':f'{y}-11-01'}.get(k,f'{y}-06-01')
def pick_events(rig, kind, upto_key=None, exclude=()):
    """rolling rule: youth = 7 most recent of (Q*,NAT,INL); senior = 6 most recent Q* within 18 months"""
    E=events.load()
    keys=[k for k in E if k[2]==rig and k[:2] not in exclude and (kind=='youth' or k[1].startswith('Q'))]
    keys.sort(key=ev_date)
    if upto_key: keys=[k for k in keys if ev_date(k)<=ev_date(upto_key)]
    last=ev_date(keys[-1]); y,m,d=map(int,last.split('-'))
    cutoff=f'{y-2}-{m+6:02d}-{d:02d}' if m<=6 else f'{y-1}-{m-6:02d}-{d:02d}'
    keys=[k for k in keys if ev_date(k)>=cutoff]
    n=7 if kind=='youth' else 6
    return [k[:2] for k in keys[-n:]]
def population(rig, evk, kind, ref_year):
    E=events.load(); people={}
    for (y,k) in evk:
        e=E.get((y,k,rig))
        for r in e['rows']:
            p=people.setdefault(r['key'],{'key':r['key'],'name':r['name'],'id':'','sex':'','age':None})
            if events.wsid(r['id']): p['id']=r['id']
            p['sex']=p['sex'] or sexof(r['sex'])
            try:
                a=int(r['age'])+(ref_year-y)
                if a>5: p['age']=a
            except: pass
    ai=events.age_index()
    for p in people.values():
        if p['key'] in ai:
            import statistics
            p['age']=ref_year-int(statistics.median(ai[p['key']]))
    groups=(YOUTH_GROUPS if kind=='youth' else SENIOR_GROUPS)[rig]; out=[]
    for p in people.values():
        for g,sx,maxage in groups:
            if sx!='*' and p['sex']!=sx: continue
            if kind=='youth' and p['age'] is None:
                p['age_unknown']=True
                if rig!='4': continue   # unknown-age ILCA 4 sailors are almost all youth; others need a known age
            elif kind=='youth' and p['age']>maxage: continue
            out.append(dict(p,group=g)); break
    return out
def build(rig, kind, ref_year, redress=None, upto_key=None, evk=None):
    evk=evk or pick_events(rig,kind,upto_key)
    pop=population(rig,evk,kind,ref_year)
    red=set()
    for (nm,ev) in (redress or []):
        if ev in evk: red.add((events.norm(nm),evk.index(ev)))
    res,dnc=ladder.compute(rig,evk,pop,red,4)
    return evk,res,dnc
if __name__=='__main__':
    rig,kind=sys.argv[1],sys.argv[2]
    evk,res,dnc=build(rig,kind,int(sys.argv[3]) if len(sys.argv)>3 else 2026)
    print(evk,dnc)
    for r in res[:15]: print(r['group'],r['rank'],r['name'],r['nett'],[s[0] for s in r['scores']])
