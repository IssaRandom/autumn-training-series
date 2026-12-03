import sys,collections;sys.path.insert(0,'tools');import backtest_ladder as b,sw,events,colmap,ladder,re
f=sys.argv[1]; rm=sys.argv[2] if len(sys.argv)>2 else 'excl_worst_incl_dnc'
d=sw.parse(sw.read(f)); rig=re.search(r'ILCA_?([467])',f).group(1)
cols=[h for h in d['tables'][0]['heads'] if h not in b.META and colmap.col_event(h,'6')]
evk=[colmap.col_event(c,rig) for c in cols]
pop=[];red=set();ovr={};truth={}
for t in d['tables']:
  for r in t['rows']:
    k=events.norm(r['HelmName']); pop.append({'key':k,'name':r['HelmName'],'group':t['name'],'id':r.get('HelmId','')})
    truth[(t['name'],k)]=[sw.score(r.get(c,'')) for c in cols]
    for i,c in enumerate(cols):
      v,code,_=sw.score(r.get(c,''))
      if code=='RDGZ': red.add((k,i))
      elif code=='RDG': ovr[(k,i)]=v
res,dnc=ladder.compute(rig,evk,pop,red,4,'entries+rdg',rm,ovr)
cnt=collections.Counter(); ex=collections.defaultdict(list)
for r in res:
  for i,(s,tv) in enumerate(zip(r['scores'],truth[(r['group'],r['key'])])):
    if tv[0] is None or abs(s[0]-tv[0])>0.051:
      key=(cols[i],tv[1] or 'place',s[1] or 'place'); cnt[key]+=1; ex[key].append((r['name'],tv[0],s[0],[x[0] for x in truth[(r['group'],r['key'])]]))
print('dnc',dnc)
for k,v in cnt.most_common(): print(v,k,ex[k][:2])
