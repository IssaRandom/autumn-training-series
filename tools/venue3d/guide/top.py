import io
from PIL import Image
from playwright.sync_api import sync_playwright
O='D:/bts-venue3d-sculta/autumn-training-series/venues/weymouth/3d/'
for a in('harbour','bay'):
    for w in('n','se','wsw'):
        Image.open(O+f'guide-{a}-{w}-1000.webp').convert('RGB').resize((420,433),Image.LANCZOS).save(O+f'card-{a}-{w}.webp',quality=74,method=6)
Image.new('RGB',(4,4)).save(O+'guide-top-2200.webp') if not __import__('os').path.exists(O+'guide-top-2200.webp') else 0
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    pg=b.new_context(viewport={'width':2200,'height':1000}).new_page()
    src=open(O+'../../3d/venue3d.js',encoding='utf-8').read(); assert src.count('PerspectiveCamera(30,')==1
    pg.route('**/venue3d.js*',lambda r:r.fulfill(body=src.replace('PerspectiveCamera(30,','PerspectiveCamera(41.127,'),content_type='text/javascript'))
    pg.goto('http://127.0.0.1:8826/venues/weymouth/'); pg.wait_for_selector('.vm.is-live',timeout=40000); pg.wait_for_timeout(6500)
    pg.evaluate('''()=>{const a=document.querySelector('.v3d').v3d;a.side=()=>0;a.under=()=>0;a.fit();a.high({t:a.view.t.clone(),az:a.view.az,el:1});
      a.scene.traverse(o=>{if(o.isInstancedMesh||(o.geometry&&o.geometry.isInstancedBufferGeometry))o.visible=false});[].concat(a.wind.meshes||[]).forEach(m=>{m.visible=false});a.uni.swellOn.value=0;a.uni.chopOn.value=0;a.moveOn()}''')
    pg.add_style_tag(content='html{overflow:hidden!important;scrollbar-gutter:auto!important}.vm-hero,.vm-text,.vm-tools,.vm-up,.vm-bar,.toc,.toc *,.nav,.v3d-labels,.read-progress{visibility:hidden!important} .vm-box::before{display:none!important}'); pg.wait_for_timeout(1500)
    im=Image.open(io.BytesIO(pg.screenshot())).convert('RGB'); print(im.size); im.save(O+'guide-top-2200.webp',quality=70,method=6)
    im.crop((600,0,1600,1000)).resize((750,750),Image.LANCZOS).save(O+'guide-top-750.webp',quality=70,method=6); b.close()
