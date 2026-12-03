import sys,glob,os,re,collections;sys.path.insert(0,os.path.dirname(__file__));import sw,events,colmap
E=events.load()
META=set('Rank Fleet Nat HelmName HelmId Ranking Club HelmSex Total Nett Sex Gender Ladder Class Division Sailor Series Name SailNo CrewEmail HelmMemberNo'.split())|{'Sailing Age','Age Grp','ISAF No','Champ No','Age group','Age Group','Helm Age','HelmAgeGroup'}
files=sys.argv[1:] or sorted(glob.glob(os.path.join(os.path.dirname(__file__),'..','truth','*.htm')))
tot=collections.Counter(); bad=collections.defaultdict(list)
for f in files:
  d=sw.parse(sw.read(f))
  rig=re.search(r'ILCA_?([467])',os.path.basename(f)).group(1)
  for t in d['tables']:
    cols=[h for h in t['heads'] if h not in META]
    for c in cols:
      ev=colmap.col_event(c,rig); e=E.get((ev[0],ev[1],rig)) if ev else None
      if not e: continue
      sc=events.overall_scores(e)
      for r in t['rows']:
        v,code,disc=sw.score(r.get(c,''))
        k=events.norm(r.get('HelmName') or r.get('Sailor') or r.get('Name') or '')
        ours=sc.get(k)
        if code.startswith('RDG'): continue
        if code=='DNC':
          ok= ours is None; tot['dnc_ok' if ok else 'dnc_bad']+=1
          if not ok: bad[os.path.basename(f)].append((c,k,'truth DNC, ours',ours))
        elif code=='':
          ok= ours is not None and abs(ours-v)<0.01
          tot['place_ok' if ok else ('place_missing' if ours is None else 'place_bad')]+=1
          if not ok: bad[os.path.basename(f)].append((c,k,'truth',v,'ours',ours))
        else: tot['code_'+code]+=1
print(dict(tot))
for f,l in bad.items():
  print('##',f,len(l))
  for x in l[:12]: print('   ',x)
