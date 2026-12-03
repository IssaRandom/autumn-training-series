import sys,os,re,urllib.request,time
d=sys.argv[2]
for u in open(sys.argv[1]).read().split():
    f=os.path.join(d,re.sub(r'[^\w.-]','_',u.split('/results/')[1]))
    if os.path.exists(f) and os.path.getsize(f)>2000: continue
    for i in range(3):
        try:
            r=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=60).read()
            open(f,'wb').write(r); print(len(r),os.path.basename(f)); break
        except Exception as e: print('ERR',u,e); time.sleep(2)
