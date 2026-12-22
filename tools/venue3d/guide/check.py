import sys
from playwright.sync_api import sync_playwright
U='http://127.0.0.1:8826/venues/weymouth/'; which=sys.argv[1]
def ok(n,v,x=''): print(('PASS ' if v else 'FAIL ')+which+' '+n,x)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    if which=='desk':
        pg=b.new_page(viewport={'width':1280,'height':800}); er=[]; pg.on('pageerror',lambda e:er.append(str(e)))
        pg.goto(U+'#bay-n'); pg.wait_for_selector('.vm.is-live',timeout=25000); pg.wait_for_timeout(5500)
        st=lambda: pg.evaluate("()=>{const v=document.querySelector('.v3d').v3d;return {note:[...document.querySelectorAll('[data-note]')].filter(n=>!n.hidden).map(n=>n.dataset.note)+'',az:+v.view.az.toFixed(2),d:+v.view.d.toFixed(2),wind:v.wind.id,y:scrollY,full:document.querySelector('[data-stage]').classList.contains('is-full')}}")
        s=st(); ok('deep link #bay-n',s['note']=='bay-N' and s['wind']=='N' and s['y']>500,s)
        pg.evaluate("window.__a=[];(function f(){__a.push(document.querySelector('.v3d').v3d.view.t.x);if(__a.length<400)requestAnimationFrame(f)})()")
        pg.click('[data-area=harbour]'); pg.wait_for_timeout(3300)
        r=pg.evaluate("()=>{const d=__a.slice(1).map((v,i)=>Math.abs(v-__a[i]));return {frames:d.filter(x=>x>1e-4).length,max:Math.max(...d),tot:Math.abs(__a.at(-1)-__a[0])}}"); ok('bay->harbour flight is gradual',r['frames']>25 and r['max']<r['tot']*.15,r)
        ok('harbour note',st()['note']=='harbour-N')
        y=pg.evaluate('scrollY'); pg.mouse.move(900,400); pg.mouse.wheel(0,300); pg.wait_for_timeout(500); ok('wheel over map scrolls page',pg.evaluate('scrollY')>y+200)
        a=st(); pg.mouse.move(900,400); pg.mouse.down(); pg.mouse.move(800,440,steps=5); pg.mouse.up(); pg.wait_for_timeout(300); ok('mouse drag moves map, no note change',st()['note']==a['note'])
        pg.click('[data-full=""]'); pg.wait_for_timeout(2500); s=st(); ok('full screen opens',s['full'] and pg.evaluate("innerWidth-document.querySelector('.vm-box').offsetWidth<=16"),s)
        ok('only close, compass, key and forecast shown',pg.evaluate("[...document.querySelectorAll('[data-box] button')].filter(b=>b.offsetParent&&!b.closest('[data-ff]')).length")==2 and pg.locator('.v3d-cond,.v3d-dial').count()==0)
        d0=s['d']; pg.mouse.move(640,300); pg.mouse.wheel(0,-300); pg.wait_for_timeout(500); ok('wheel zooms in full screen',st()['d']<d0)
        pg.click('[data-ff] [data-vf-day]:nth-child(3)'); pg.wait_for_timeout(1200); ok('forecast day works in full screen',pg.evaluate("document.querySelector('.v3d').v3d.forecast.i")>0 and 'knots' in pg.inner_text('[data-ff] [data-vf-now]'),pg.inner_text('[data-ff] [data-vf-now]'))
        c0=pg.evaluate("(()=>{const v=document.querySelector('.v3d').v3d.view;return [v.t.x,v.t.z,v.d]})()")
        y=pg.evaluate('scrollY'); pg.keyboard.press('Escape'); pg.wait_for_timeout(2800); s=st(); ok('Esc closes, same place, guide wind back',not s['full'] and abs(s['y']-y)<3 and s['wind']=='N',s); c1=pg.evaluate("(()=>{const v=document.querySelector('.v3d').v3d.view;return [v.t.x,v.t.z,v.d]})()"); ok('closing keeps the place and zoom',max(abs(a-b) for a,b in zip(c0,c1))<.01,(c0,c1)); pg.click('[data-area=harbour]'); pg.wait_for_timeout(2600); ok('Harbour button re-centres',abs(st()['d']-c1[2])>.2,st())
        pg.click('[data-full=""]'); pg.wait_for_timeout(700); pg.go_back(); pg.wait_for_timeout(700); ok('browser Back closes it',not st()['full'] and 'weymouth' in pg.url,pg.url)
        ok('no page errors',not er,er)
    if which=='phone':
        c=b.new_context(viewport={'width':375,'height':812},has_touch=True,is_mobile=True,device_scale_factor=2); pg=c.new_page(); er=[]; pg.on('pageerror',lambda e:er.append(str(e)))
        pg.goto(U); pg.wait_for_selector('.vm.is-live',timeout=25000); pg.wait_for_timeout(5500)
        pg.locator('[data-area=bay]').tap(); pg.wait_for_timeout(2600)
        n=pg.evaluate("[...document.querySelectorAll('[data-note]')].find(n=>!n.hidden).getBoundingClientRect().top"); sb=pg.evaluate("document.querySelector('[data-stage]').getBoundingClientRect().bottom"); ok('Bay from hero lands on note just under map',0<n-sb<60,(n,sb))
        pg.touchscreen.tap(150,170); pg.wait_for_timeout(400); print('tap on map ->',pg.evaluate("[...document.querySelectorAll('[data-note]')].find(n=>!n.hidden).dataset.note"))
        small=pg.evaluate("[...document.querySelectorAll('.vm-bar button,.vm-tools button,.vf button,.vm-next')].filter(e=>e.offsetParent&&(e.offsetHeight<44||e.offsetWidth<36)).map(e=>e.innerText.trim()+' '+e.offsetWidth+'x'+e.offsetHeight)"); ok('tap sizes',len(small)<=2,small)
        for w in (320,360): 
            pg.set_viewport_size({'width':w,'height':700}); pg.wait_for_timeout(300); r=pg.evaluate("[document.documentElement.scrollWidth-innerWidth,Math.min(...[...document.querySelectorAll('.vm-bar button')].map(b=>b.getBoundingClientRect().left)),Math.max(...[...document.querySelectorAll('.vm-bar button')].map(b=>b.getBoundingClientRect().right))-innerWidth]"); ok(f'fits {w}',r[0]<=0 and r[1]>=0 and r[2]<=0,r)
        pg.set_viewport_size({'width':375,'height':812}); pg.evaluate("document.querySelector('#forecast').scrollIntoView()"); pg.wait_for_timeout(2600); pg.screenshot(path='D:/Temp/fc2x.png'); ok('no page errors',not er,er)
    if which=='plain':
        c=b.new_context(viewport={'width':1280,'height':800},reduced_motion='reduce'); pg=c.new_page(); pg.goto(U); pg.wait_for_timeout(900); pg.click('[data-area=bay]'); pg.wait_for_timeout(300)
        ok('reduced motion: buttons still swap notes',pg.evaluate("[...document.querySelectorAll('[data-note]')].filter(n=>!n.hidden).map(n=>n.dataset.note)+''")=='bay-WSW'); ok('still picture shown',pg.evaluate("document.querySelector('.v3d-still').naturalWidth>0")); ok('full-screen button hidden',not pg.is_visible('[data-full=""]')); pg.screenshot(path='D:/Temp/rm.png')
        c=b.new_context(viewport={'width':1280,'height':800},java_script_enabled=False); pg=c.new_page(); pg.goto(U); ok('no JS: six notes readable',pg.locator('[data-note]').count()==6 and all(pg.locator('[data-note]').nth(i).is_visible() for i in range(6)))
    b.close()
