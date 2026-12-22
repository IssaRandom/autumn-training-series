import json
from playwright.sync_api import sync_playwright
src=open('D:/bts-venue3d-sculta/autumn-training-series/venues/3d/venue3d.js',encoding='utf-8').read()
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']); pg=b.new_page(viewport={'width':2200,'height':1000})
    pg.route('**/venue3d.js*',lambda r:r.fulfill(body=src.replace('PerspectiveCamera(30,','PerspectiveCamera(41.127,'),content_type='text/javascript'))
    pg.goto('http://127.0.0.1:8826/venues/weymouth/'); pg.wait_for_selector('.vm.is-live',timeout=40000); pg.wait_for_timeout(5500)
    r=pg.evaluate('''()=>{const a=document.querySelector('.v3d').v3d;a.side=()=>0;a.under=()=>0;a.fit();a.high({t:a.view.t.clone(),az:a.view.az,el:1});a.draw(performance.now()/1000);
     const P=[];for(let x=-14000;x<=16000;x+=5000)for(let y=-14000;y<=14000;y+=4000)P.push([x,y,...a.project(x,y)]);return P}'''); json.dump(r,open('hom.json','w')); b.close()
