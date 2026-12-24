import sys,io
from PIL import Image
from playwright.sync_api import sync_playwright
m=sys.argv[1]; vw,vh,dpr,W=(375,812,2,750) if m=='750' else (1500,850,1.25,1000)
CSS='.vm-tools,.vm-up,.vm-bar,.vm-fullbar,.v3d-ui,.toc,.toc *,.vm-x,.vm-ff,[class*=toc],[class*=toc] *,.nav,.v3d-labels{visibility:hidden!important} .vm-stage *::after,.vm-stage *::before{display:none!important}'
O='D:/bts-venue3d-sculta/autumn-training-series/venues/weymouth/3d/'
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_context(viewport={'width':vw,'height':vh},device_scale_factor=dpr).new_page()
    for n in (['high'] if len(sys.argv)>2 else ['overview'])+([] if len(sys.argv)>2 else [a+'-'+w for a in('harbour','bay') for w in('n','se','wsw')]):
        pg.goto('about:blank'); pg.goto('http://127.0.0.1:8826/venues/weymouth/'+('' if n in('overview','high') else '#'+n)); pg.wait_for_selector('.vm.is-live',timeout=30000); pg.wait_for_timeout(6500)
        if n=='high': pg.evaluate("(()=>{const a=document.querySelector('.v3d').v3d;a.high({t:a.view.t.clone(),az:a.view.az-.5+.5,el:1})})()"); pg.wait_for_timeout(1500)
        m=='750' and pg.evaluate("scrollBy({top:document.querySelector('[data-stage]').getBoundingClientRect().top,behavior:'instant'})"); pg.wait_for_timeout(200)
        pg.add_style_tag(content=CSS); r=pg.evaluate("(()=>{const r=document.querySelector('[data-venue3d]').getBoundingClientRect();return[r.x,r.y,r.width,Math.min(r.height,innerHeight-r.y)]})()")
        im=Image.open(io.BytesIO(pg.screenshot(clip=dict(x=r[0],y=r[1],width=r[2],height=r[3])))).convert('RGB'); im=im.resize((W,round(im.height*W/im.width)),Image.LANCZOS); im.save(O+f'guide-{n}-{m}.webp',quality=72,method=6)
        print(m,n,im.size,pg.evaluate("document.querySelector('.v3d').v3d.wind.id"))
    b.close()
