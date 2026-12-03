import sys,glob,os,re,collections;sys.path.insert(0,os.path.dirname(__file__));import sw,events,colmap,ladder
META=set('Rank Fleet Nat HelmName HelmId Ranking Club HelmSex Total Nett Sex Gender Ladder Class Division Sailor Series Name SailNo CrewEmail HelmMemberNo'.split())|{'Sailing Age','Age Grp','ISAF No','Champ No','Age group','Age Group','Helm Age','HelmAgeGroup'}
def rk(s): m=re.match(r'(\d+)',s or ''); return int(m.group(1)) if m else None
def run(f, dnc_mode='entries+rdg', rdg_mode='excl_worst_incl_dnc', verbose=False):
    d=sw.parse(sw.read(f))
    rig=re.search(r'ILCA_?([467])',os.path.basename(f)).group(1)
    cap=d['tables'][0]['caption']; m=re.search(r'To count: (\d+)',cap); count=int(m.group(1))
    cols=[h for h in d['tables'][0]['heads'] if h not in META and colmap.col_event(h,'6')]
    evk=[colmap.col_event(c,rig) for c in cols]
    if any(e is None or e[1].startswith('OTHER') or events.load().get((e[0],e[1],rig)) is None for e in evk): return None
    pop=[];red=set();ovr={};truth={}
    for t in d['tables']:
        for r in t['rows']:
            k=events.norm(r.get('HelmName') or r.get('Sailor') or r.get('Name') or '')
            pop.append({'key':k,'name':r.get('HelmName'),'group':t['name'],'id':r.get('HelmId') or r.get('ISAF No') or ''})
            truth[(t['name'],k)]=(rk(r.get('Rank')),sw.score(r.get('Nett',''))[0],[sw.score(r.get(c,'')) for c in cols])
            for i,c in enumerate(cols):
                v,code,_=sw.score(r.get(c,''))
                if code=='RDGZ': red.add((k,i))
                elif code in ('RDG','RDGA'): 
                    if 'RDGZ' in d.get('codes','') : pass
                    ovr[(k,i)]=v
    if dnc_mode=='truth':
        dm=[]
        for i,c in enumerate(cols):
            v=[sw.score(r.get(c,''))[0] for t in d['tables'] for r in t['rows'] if sw.score(r.get(c,''))[1]=='DNC']
            dm.append(v[0] if v else 999)
        dnc_mode=dm
    res,dnc=ladder.compute(rig,evk,pop,red,count,dnc_mode,rdg_mode,ovr)
    st=collections.Counter(); diffs=[]
    for r in res:
        tr=truth[(r['group'],r['key'])]
        st['n']+=1
        st['nett_ok']+= abs(r['nett']-tr[1])<0.051
        st['rank_ok']+= r['rank']==tr[0]
        if r['rank']==tr[0] and tr[0]<=10: st['top10_ok']+=1
        if tr[0] and tr[0]<=10: st['top10_n']+=1
        rd=[ (s[0],tv[0]) for s,tv in zip(r['scores'],tr[2]) if s[1]=='RDGZ']
        for a,b in rd:
            st['rdg_n']+=1; st['rdg_ok']+= b is not None and abs(a-b)<0.051
        if abs(r['nett']-tr[1])>=0.051 or r['rank']!=tr[0]: diffs.append((r['group'][:12],r['name'],'rank',tr[0],r['rank'],'nett',tr[1],r['nett'],[ (s[0],s[1]) for s in r['scores']],[ (x[0],x[1]) for x in tr[2]]))
    if verbose:
        for x in sorted(diffs,key=lambda x:(x[6]==x[7], x[3] or 999))[:12]: print('   ',x)
    return st,dnc
if __name__=='__main__':
    dm=sys.argv[1] if len(sys.argv)>1 else 'entries+rdg'; rm=sys.argv[2] if len(sys.argv)>2 else 'excl_worst_incl_dnc'
    v='-v' in sys.argv
    for f in sorted(glob.glob(os.path.join(os.path.dirname(__file__),'..','truth','*.htm'))):
        r=run(f,dm,rm,v)
        if not r: print(os.path.basename(f),'skipped (non-qualifier event column)'); continue
        st,dnc=r
        print(f"{os.path.basename(f):45} n={st['n']:3} nett {st['nett_ok']/st['n']:.0%}  rank {st['rank_ok']/st['n']:.0%}  top10 {st['top10_ok']}/{st['top10_n']}  rdg {st['rdg_ok']}/{st['rdg_n']}")
