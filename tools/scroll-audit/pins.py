from playwright.sync_api import sync_playwright
B="http://127.0.0.1:8765"
CASES=[("/advice/new-to-ilca/","[data-hz]","[data-hz] [data-diag-item]"),("/advice/volos-guide/","[data-road]","[data-road] .vg-road__stops li")]
with sync_playwright() as p:
    b=p.chromium.launch()
    for vn,args in (("phone",dict(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)),("desk",dict(viewport={"width":1280,"height":800}))):
        c=b.new_context(**args); pg=c.new_page()
        for url,box,item in CASES:
            pg.goto(B+url,wait_until="networkidle"); pg.wait_for_timeout(1000)
            top,h,vh=pg.evaluate(f"(()=>{{const r=document.querySelector('{box}').getBoundingClientRect();return [r.top+scrollY,r.height,innerHeight]}})()")
            n=pg.evaluate(f"document.querySelectorAll('{item}').length")
            full=0; tot=0
            y=top
            while y<top+h-vh:
                pg.evaluate(f"scrollTo(0,{y})"); pg.wait_for_timeout(40)
                ok=pg.evaluate(f"""(()=>{{const vw=document.documentElement.clientWidth;return [...document.querySelectorAll('{item}')].some(e=>{{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=vw+1&&r.width>0}})}})()""")
                full+=ok; tot+=1; y+=20
            print(vn,url,f"{n} cards, pin scroll {(h-vh)/vh:.1f} screens = {(h-vh)/max(1,n-1):.0f}px per card; a whole card on screen {100*full/max(1,tot):.0f}% of the time")
        c.close()
    # Volos guide height jump
    c=b.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True); pg=c.new_page()
    pg.goto(B+"/advice/volos-guide/",wait_until="networkidle"); pg.wait_for_timeout(1000)
    snap="""(()=>{const o={};document.querySelectorAll('main *').forEach((e,i)=>{if(e.children.length&&e.offsetHeight>40)o[i]=[e.offsetHeight,e.tagName+'.'+(e.className&&e.className.baseVal===undefined?e.className:'').split(' ').slice(0,2).join('.')]});return o})()"""
    pg.evaluate("scrollTo(0,30500)"); pg.wait_for_timeout(600); a=pg.evaluate(snap)
    for y in range(30500,32400,150): pg.mouse.wheel(0,150); pg.wait_for_timeout(150)
    pg.wait_for_timeout(800); z=pg.evaluate(snap)
    ch=[(z[k][1],a[k][0],z[k][0]) for k in z if k in a and abs(z[k][0]-a[k][0])>40]
    ch.sort(key=lambda t:t[2]-t[1]); print("grew:",ch[:12])
    b.close()
