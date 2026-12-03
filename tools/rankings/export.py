"""Export current ladders as JSON for the site (population + redress seeded from UKLA's last published ladder)."""
import sys,os,re,json;sys.path.insert(0,os.path.dirname(__file__));import sw,events,colmap,ladder,backtest_ladder as b
SRC=[('ilca4-youth','ILCA 4 Youth','truth/live_20261123_ILCA_4_ladder.htm','4',{'Youth Girl Ranking':'Girls U18','Youth Boy Ranking':'Boys U18'}),
     ('ilca6-youth','ILCA 6 Youth & U21','truth/live_20261123_ILCA_6_Rolling_Ladder.htm','6',{'Youth Woman Ladder':'Girls U21','Youth Man Ladder':'Boys U19'}),
     ('ilca7-youth','ILCA 7 U21','truth/live_20261123_ILCA_7_Rolling_Ladder.htm','7',{'Youth Ranking':'U21'}),
     ('ilca6-senior','ILCA 6 Senior','truth/live_20261020_ILCA_6_qualifiers_2023.htm','6',{'Woman HelmSex':'Women','Man HelmSex':'Men'}),
     ('ilca7-senior','ILCA 7 Senior','truth/live_20261020_ILCA_7_qualifiers_2023.htm','7',{'Overall':'Overall'})]
NICE={'Q':'National Open ','NAT':'Nationals','INL':'Inlands'}
E=events.load(); out=[]
for lid,title,f,rig,gn in SRC:
    d=sw.parse(sw.read(f)); cols=[h for h in d['tables'][0]['heads'] if h not in b.META and colmap.col_event(h,'6')]
    evk=[colmap.col_event(c,rig) for c in cols]
    pop=[];fixed={};info={}
    for t in d['tables']:
        for r in t['rows']:
            k=events.norm(r['HelmName']); pop.append({'key':k,'name':r['HelmName'],'group':gn[t['name']],'id':r.get('HelmId','')})
            info[k]={'club':r.get('Club',''),'age':r.get('Sailing Age','')}
            for i,c in enumerate(cols):
                v,code,_=sw.score(r.get(c,''))
                if code=='RDGZ': fixed[(k,i)]=v
    res,dnc=ladder.compute(rig,evk,pop,set(),4,fixed_rdgz=fixed)
    evs=[]
    for (y,k) in evk:
        e=E[(y,k,rig)]; venue=re.sub(r'.*_(WPNSA|WARSASH|ELYC|GWSC|PlasHeli|Draycote|Grafham).*',r'\1',e['file'])
        evs.append({'label':(f"NO{k[1]}" if k.startswith('Q') else NICE[k]),'year':y,'date':e['date'] or str(y),'venue':venue.title() if venue!=e['file'] else ''})
    groups={}
    for r in res:
        groups.setdefault(r['group'],[]).append({'r':r['rank'],'n':r['name'],'c':info[r['key']]['club'],'a':info[r['key']]['age'],'nett':r['nett'],
            's':[[s[0],s[1],1 if s[2] else 0] for s in r['scores']]})
    out.append({'id':lid,'title':title,'rig':rig,'count':4,'events':evs,'dnc':dnc,'groups':[{'name':g,'rows':rows} for g,rows in groups.items()]})
json.dump({'updated':'2026-11-29','ladders':out},open(sys.argv[1],'w'),separators=(',',':'))
print(sum(len(g['rows']) for l in out for g in l['groups']),'rows', os.path.getsize(sys.argv[1]),'bytes')
