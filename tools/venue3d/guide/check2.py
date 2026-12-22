"""22 Dec round 3 checks: Poole pointer, the calm map in the parents' picks, live wind card. Run: check2.py desk | phone | side"""
import sys
from playwright.sync_api import sync_playwright
U='http://127.0.0.1:8826/venues/weymouth/'; m=sys.argv[1]; O=sys.argv[2] if len(sys.argv)>2 else None
def ok(n,v,x=''): print('PASS' if v else 'FAIL',m,n,x)
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist'])
    vp={'desk':(1280,800),'phone':(375,812),'side':(812,375)}[m]; t=m!='desk'
    pg=b.new_context(viewport=dict(width=vp[0],height=vp[1]),has_touch=t,is_mobile=t,device_scale_factor=2 if t else 1).new_page(); er=[]; pg.on('pageerror',lambda e:er.append(str(e)))
    shot=lambda n:O and pg.screenshot(path=f'{O}{m}-{n}.png')
    pg.goto(U); pg.wait_for_selector('.vm.is-live',timeout=30000)
    if m=='phone': pg.evaluate("scrollTo({top:document.querySelector('[data-stage]').getBoundingClientRect().top,behavior:'instant'})")
    pg.wait_for_timeout(6500)
    link="(()=>{const a=document.querySelector('.v3d-link'),r=a.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {off:a.classList.contains('is-off'),op:+a.style.opacity,hit:!!h&&a.contains(h),href:a.getAttribute('href'),h:Math.round(r.height)}})()"
    l=pg.evaluate(link); ok('Poole pointer on the first view, can be tapped',l['off'] and l['op']==1 and l['hit'] and l['href']=='/camps/' and l['h']>=44,l)
    pg.evaluate("document.querySelector('[data-full=\"\"]').click()"); pg.wait_for_timeout(4800 if t else 2200); l=pg.evaluate(link); ok('pointer in full screen',l['off'] and l['hit'],l); shot('full')
    pg.evaluate("(()=>{const v=document.querySelector('.v3d').v3d;v.flyTo(v.spot(6000,-3000,14,-1.2,.2),.2)})()"); pg.wait_for_timeout(1300); l=pg.evaluate(link); y=pg.evaluate("document.querySelector('.v3d').v3d.project(31810,-12470)[1]"); ok('turned towards Poole: label at the place (pointer stays if there is no room above it)',l['op']==1 and l['off']==(y<38),(round(y),l)); shot('poole')
    f=pg.evaluate("new Promise(r=>{let n=0,t0=performance.now();(function s(){n++;const d=performance.now()-t0;d<2000?requestAnimationFrame(s):r(Math.round(n/d*1000))})()})"); ok('frames a second with the glass over the map',f>=40,f)
    pg.evaluate("document.querySelector('[data-close]').click()"); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('#picks-eat').scrollIntoView({block:'center',behavior:'instant'})"); pg.wait_for_timeout(900); pg.evaluate("document.querySelector('.recs-chip[data-cat=eat]').click()"); pg.wait_for_timeout(2600)
    s=pg.evaluate("(()=>{const v=document.querySelector('.v3d').v3d;return {in:!!document.querySelector('.recs-map .v3d'),wind:v.wind.on,swell:v.uni.swellOn.value,chop:v.uni.chopOn.value,canvases:document.querySelectorAll('.v3d-canvas').length}})()"); ok('same map in the picks, no wind or waves',s=={'in':True,'wind':False,'swell':0,'chop':0,'canvases':1},s)
    pins=pg.evaluate("(()=>{const m=document.querySelector('.recs-map').getBoundingClientRect();return [...document.querySelectorAll('.vp-pin:not(.is-out) i')].map(i=>{const r=i.getBoundingClientRect();return r.x>m.x&&r.right<m.right&&r.y>m.y&&r.bottom<m.bottom})})()"); ok('every pin of the group is inside the map',len(pins)==3 and all(pins),pins); shot('picks')
    pg.evaluate("[...document.querySelectorAll('.vp-pin:not(.is-out)')].find(x=>x.innerText.includes('Shalim')||x.getAttribute('aria-label').includes('Shalim')).click()"); pg.wait_for_timeout(1500); r=pg.evaluate("[...document.querySelectorAll('.rec.is-on h3')].map(h=>h.textContent)+''"); ok('tapping a pin reads its card','Shalim' in r,r)
    pg.evaluate("document.querySelector('.vm-live').scrollIntoView({block:'center',behavior:'instant'})"); pg.wait_for_timeout(1800); shot('live')
    s=pg.evaluate("(()=>{const e=document.querySelector('.v3d'),v=e.v3d;return [e.parentNode.className.includes('vm-box'),v.wind.on,v.uni.swellOn.value,v.uni.chopOn.value,document.documentElement.scrollWidth<=innerWidth]})()"); ok('map back at the top with wind and waves, nothing sticks out',s==[True,True,1,1,True],s)
    ok('no page errors',not er,er); b.close()
