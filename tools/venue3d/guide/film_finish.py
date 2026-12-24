# records what the compositor really shows, then lays out frames round the finish; also page + worker frame gaps
import sys,io,base64
from PIL import Image
from playwright.sync_api import sync_playwright
ph=sys.argv[1]=='phone'; W,H=(390,844) if ph else (1440,810)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']); x=b.new_context(viewport={'width':W,'height':H},is_mobile=ph,has_touch=ph,device_scale_factor=2 if ph else 1); pg=x.new_page(); c=x.new_cdp_session(pg); F=[]; er=[]; pg.on('pageerror',lambda e:er.append(str(e)[:150]))
    pg.add_init_script("""window.__e={};window.__g=[];const M=n=>{__e[n]??=Date.now()};new MutationObserver(()=>{const l=document.querySelector('.vm-load');if(document.querySelector('.vm.is-live'))M('ready');if(l&&l.classList.contains('is-out'))M('fade');if(__e.fade&&!l)M('gone')}).observe(document,{subtree:true,childList:true,attributes:true});let q=0;(function f(t){if(q)__g.push([Date.now(),t-q]);q=t;requestAnimationFrame(f)})(0)""")
    def fr(m): F.append((m['metadata']['timestamp']*1000,m['data'])); c.send('Page.screencastFrameAck',{'sessionId':m['sessionId']})
    rec=len(sys.argv)<3
    if rec: c.on('Page.screencastFrame',fr); c.send('Page.startScreencast',{'format':'jpeg','quality':60,'maxWidth':480,'maxHeight':420})
    pg.goto('http://127.0.0.1:8826/venues/weymouth/',wait_until='commit')
    if ph: pg.wait_for_function("document.querySelector('[data-stage]')&&document.readyState!='loading'"); pg.evaluate("document.querySelector('[data-stage]').scrollIntoView({behavior:'instant'})")
    pg.wait_for_function('window.__e&&__e.gone',timeout=30000); pg.wait_for_timeout(2500); e=pg.evaluate('__e'); r=e['ready']; g=pg.evaluate('__g')
    print('finish',e['fade']-r,'ms, removed',e['gone']-r,'| page frame gaps ready..+4s over 34 ms:',[(round(t-r),round(d)) for t,d in g if -100<t-r<4000 and d>34],er)
    if rec:
        T=[-150,0,150,300,450,600,750,900,1000,1100,1200,1300,1400,1500,1700,1900,2300,2800,3500,4300]; ims=[]
        for t in T: ims.append((t,Image.open(io.BytesIO(base64.b64decode(min(F,key=lambda f:abs(f[0]-r-t))[1]))).convert('RGB')))
        w,h=ims[0][1].size; w2=320 if not ph else round(w*320/h); h2=round(h*w2/w); S=Image.new('RGB',(5*w2 if not ph else 10*w2,(4 if not ph else 2)*h2)); n=5 if not ph else 10
        for k,(t,i) in enumerate(ims): S.paste(i.resize((w2,h2)),(k%n*w2,k//n*h2))
        S.save(f'film_{sys.argv[1]}.png'); print('frames in the last second:',sum(0<=f[0]-r<=1000 for f in F))
        import numpy as np
        Q=[(t-r,np.asarray(Image.open(io.BytesIO(base64.b64decode(d))).convert('RGB').resize((120,68)),float)) for t,d in F if -300<t-r<2600]
        gp=[(round(b[0]),round(b[0]-a[0])) for a,b in zip(Q,Q[1:])]; df=[(round(b[0]),round(float(abs(b[1]-a[1]).mean()),1)) for a,b in zip(Q,Q[1:])]
        print('longest pauses (at,ms):',sorted(gp,key=lambda x:-x[1])[:4],'| biggest frame changes in the drawing:',sorted([d for d in df if d[0]<950],key=lambda x:-x[1])[:3],'| at the handover 950-1700:',max(d[1] for d in df if 950<=d[0]<1700))
    if rec: c.remove_listener('Page.screencastFrame',fr); c.send('Page.stopScreencast')
    b.close()
