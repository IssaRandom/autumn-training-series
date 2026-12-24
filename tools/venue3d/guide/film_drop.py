# tracer brightness, count and wind changes through the opening drop: python trace.py desk|phone [picture]
import sys,io,base64
from PIL import Image
from playwright.sync_api import sync_playwright
ph=sys.argv[1]=='phone'; W,H=(390,844) if ph else (1440,810)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']); pg=b.new_page(viewport={'width':W,'height':H}); er=[]; pg.on('pageerror',lambda e:er.append(str(e)[:150])); c=pg.context.new_cdp_session(pg); F=[]
    pg.add_init_script("""window.__r=[];window.__f=0;(function f(){const a=window.__api||=document.querySelector('[data-venue3d]')?.v3d,l=document.querySelector('.vm-load');if(l&&l.classList.contains('is-out'))__f||=Date.now();if(a&&a.wind){const w=a.wind,m=w.meshes[0];let s=0,n=0;if(m&&m.visible){for(const k in m.geometry.attributes){const A=m.geometry.attributes[k];if(A.itemSize==2){for(let i=0;i<A.array.length;i+=48){s+=A.array[i];if(A.array[i]>.05)n++}break}}}__r.push([Date.now(),+a.view.d.toFixed(2),w.id,n,!!(m&&m.visible),w.nAct,+(w.t-(w.t0||0)).toFixed(2)])}requestAnimationFrame(f)})()""")
    def fr(m): F.append((m['metadata']['timestamp']*1000,m['data'])); c.send('Page.screencastFrameAck',{'sessionId':m['sessionId']})
    c.on('Page.screencastFrame',fr); c.send('Page.startScreencast',{'format':'jpeg','quality':70,'maxWidth':640,'maxHeight':640})
    pg.goto('http://127.0.0.1:8826/venues/weymouth/',wait_until='commit')
    if ph: pg.wait_for_function("document.querySelector('[data-stage]')&&document.readyState!='loading'"); pg.evaluate("document.querySelector('[data-stage]').scrollIntoView({behavior:'instant'})")
    pg.wait_for_function('window.__f',timeout=30000); pg.wait_for_timeout(5800); R=pg.evaluate('__r'); f=pg.evaluate('__f'); c.remove_listener('Page.screencastFrame',fr); c.send('Page.stopScreencast')
    last=-9e9
    for r in R:
        if r[0]-f-last>=200 and r[0]-f>-1000: last=r[0]-f; print(last,*r[1:])
    T=[0,200,400,600,800,1000,1300,1600,2000,2300,2600,2900,3200,3400,3600,3800,4000,4300,4800,5500]
    ims=[Image.open(io.BytesIO(base64.b64decode(min(F,key=lambda q:abs(q[0]-f-t))[1]))).convert('RGB') for t in T]; w,h=ims[0].size
    if ph: ims=[i.crop((0,0,w,h//2)) for i in ims]
    else: ims=[i.crop((w*2//5,0,w,h)) for i in ims]
    w,h=ims[0].size; S=Image.new('RGB',(5*w,4*h)); [S.paste(i,(k%5*w,k//5*h)) for k,i in enumerate(ims)]; S.save(f'trace_{sys.argv[1]}.png'); print(er); b.close()
