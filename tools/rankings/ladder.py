"""Compute an ILCA UK rolling ladder from event results."""
import sys,os,re;sys.path.insert(0,os.path.dirname(__file__));import events
def compute(rig, event_keys, population, redress, count=4, dnc_mode='entries+rdg', rdg_mode='excl_worst_incl_dnc', overrides=None, fixed_rdgz=None):
    """event_keys: list of (year,kind); population: list of dict(name,key,group);
    redress: set of (key, event_index) given RDGz (avg). overrides: {(key,idx): fixed points} (RDG set by hearing)
    returns list of rows sorted by rank: key,name,group,scores[(pts,code,counted)],nett,rank"""
    E=events.load(); overrides=overrides or {}
    evs=[E.get((y,k,rig)) for (y,k) in event_keys]
    places=[events.overall_scores(e) if e else {} for e in evs]
    rdg_count=[0]*len(evs)
    fixed_rdgz=fixed_rdgz or {}
    redress=set(redress)|set(fixed_rdgz)
    for (k,i) in redress: rdg_count[i]+=1
    dnc=[]
    for i,e in enumerate(evs):
        n=len(e['rows']) if e else 0
        if dnc_mode=='entries+rdg': dnc.append(n+rdg_count[i]+1)
        elif dnc_mode=='finishers': dnc.append(sum(r['finished'] for r in e['rows'])+1 if e else 1)
        elif isinstance(dnc_mode,list): dnc.append(dnc_mode[i])
        else: dnc.append(n+1)
    out=[]
    for p in population:
        k=p['key']; sc=[]
        for i in range(len(evs)):
            if (k,i) in overrides: sc.append([overrides[(k,i)],'RDG'])
            elif (k,i) in redress: sc.append([None,'RDGZ'])
            elif events.lookup(places[i],k,p.get('id')) is not None: sc.append([events.lookup(places[i],k,p.get('id')),''])
            else: sc.append([float(dnc[i]),'DNC'])
        real=[s[0] for s in sc if s[1] not in ('RDGZ',)]
        if any(s[1]=='RDGZ' for s in sc):
            base=sorted(real)
            if rdg_mode=='excl_worst_incl_dnc': base=base[:-1] if len(base)>1 else base
            elif rdg_mode=='all': pass
            elif rdg_mode=='excl_worst_no_dnc':
                base=sorted(s[0] for s in sc if s[1]=='' or s[1]=='RDG'); base=base[:-1] if len(base)>1 else base
            import math
            avg=math.floor(sum(base)/len(base)*10+1e-9)/10 if base else 0
            for i2,s in enumerate(sc):
                if s[1]=='RDGZ': s[0]=fixed_rdgz.get((k,i2),avg)
        order=sorted(range(len(sc)),key=lambda i:(sc[i][0],i))
        cnt=set(order[:count])
        nett=round(sum(sc[i][0] for i in cnt),2)
        out.append({'key':k,'name':p.get('name',k),'group':p.get('group',''),'scores':[(s[0],s[1],i in cnt) for i,s in enumerate(sc)],'nett':nett,
                    'tb':sorted(sc[i][0] for i in cnt),'last':[s[0] for s in reversed(sc)]})
    out.sort(key=lambda r:(r['nett'],r['tb'],r['last']))
    # ranks within group
    for g in {r['group'] for r in out}:
        rs=[r for r in out if r['group']==g]
        for i,r in enumerate(rs):
            if i and (r['nett'],r['tb'],r['last'])==(rs[i-1]['nett'],rs[i-1]['tb'],rs[i-1]['last']): r['rank']=rs[i-1]['rank']
            else: r['rank']=i+1
    return out, dnc
