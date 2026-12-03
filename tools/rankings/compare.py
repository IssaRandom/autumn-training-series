import sys,os,re,collections;sys.path.insert(0,os.path.dirname(__file__));import sw,events,predict,colmap,backtest_ladder as b
def truth_table(f):
    d=sw.parse(sw.read(f)); cols=[h for h in d['tables'][0]['heads'] if h not in b.META and colmap.col_event(h,'6')]
    T={};red=[]
    for t in d['tables']:
        g=t['name']
        for r in t['rows']:
            k=events.norm(r['HelmName']); T[(g,k)]=(int(re.match(r'\d+',r['Rank']).group()),sw.score(r['Nett'])[0],r['HelmName'])
            for i,c in enumerate(cols):
                if sw.score(r.get(c,''))[1]=='RDGZ': red.append((r['HelmName'],colmap.col_event(c,'6')))
    return T,red,[colmap.col_event(c,'6') for c in cols]
def gmap(tg,groups):
    tg=tg.replace('Female','Woman').replace('Male','Man')
    for g in groups:
        if tg.lower().startswith(g.lower()+' ') or tg.lower()==g.lower() or tg.split()[0]==g.split()[-1]: return g
    for g in groups:
        if g.split()[-1].lower() in tg.lower(): return g
def run(f,rig,kind,year,use_red):
    T,red,cols=truth_table(f)
    evk,res,dnc=predict.build(rig,kind,year,red if use_red else None,evk=cols)
    groups=sorted({r['group'] for r in res},key=len,reverse=True)
    P={(r['group'],r['key']):r for r in res}
    st=collections.Counter(); err=[]
    for (tg,k),(rk,nett,nm) in T.items():
        g=gmap(tg,groups); p=P.get((g,k))
        st['n']+=1
        if not p: st['missing']+=1; continue
        st['exact']+= p['rank']==rk; err.append(abs(p['rank']-rk))
        if rk<=10: st['t10n']+=1; st['t10']+= p['rank']==rk
    extra=len([1 for (g,k) in P if not any(gmap(tg,groups)==g and kk==k for (tg,kk) in T)])
    for tg in {tg for tg,_ in T}:
        g=gmap(tg,groups)
        tt=sorted([(v[0],k) for (x,k),v in T.items() if x==tg])[:10]; pp=sorted([(r['rank'],r['key']) for r in res if r['group']==g])[:10]
        st['top10set']+= len({k for _,k in tt}&{k for _,k in pp}); st['top10setn']+=10
    return st,extra,sum(err)/len(err) if err else 0
if __name__=='__main__':
    for f,rig,kind,yr in [('live_20261123_ILCA_4_ladder.htm','4','youth',2026),('live_20261123_ILCA_6_Rolling_Ladder.htm','6','youth',2026),('live_20261123_ILCA_7_Rolling_Ladder.htm','7','youth',2026),('live_20261020_ILCA_6_qualifiers_2023.htm','6','senior',2026),('live_20261020_ILCA_7_qualifiers_2023.htm','7','senior',2026),('wb_20240619_ILCA_6_qualifiers_2023.htm','6','senior',2024)]:
        for ur in (True,False):
            st,extra,mae=run('truth/'+f,rig,kind,yr,ur)
            print(f"{f[:38]:38} redress={'known' if ur else 'none '}  sailors={st['n']} missing={st['missing']} extra={extra}  exact rank {st['exact']/st['n']:.0%}  mean err {mae:.2f}  top10 exact {st['t10']}/{st['t10n']}  top10 same people {st['top10set']}/{st['top10setn']}")
