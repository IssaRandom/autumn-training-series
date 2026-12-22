"""Make the shareable copy of the 3D test page (venues/3d/try.html) for a claude.ai artifact.

python tools/venue3d/board.py OUTDIR     -> OUTDIR/index.html, pack.bin (all wind / chop / wave tables in one file) + the map's own files
Publish every file in OUTDIR with its path relative to OUTDIR.
"""
import json, os, re, shutil, struct, sys
SITE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'autumn-training-series')
B = os.path.join(sys.argv[1], ''); D = os.path.join(SITE, 'venues/weymouth/3d', '')
for f in ('assets/vendor/three-0.170.min.js', 'venues/3d/venue3d.css', 'venues/3d/venue3d.js') + tuple('venues/weymouth/3d/' + n for n in
          ('day-2048.webp', 'day-4096.webp', 'forecast.json', 'height.png', 'meta.json', 'ring-day-2048.webp', 'ring-day-4096.webp', 'ring-height.png')):
    os.makedirs(os.path.dirname(B + f), exist_ok=True); shutil.copy(os.path.join(SITE, f), B + f)
names=[f for f in sorted(os.listdir(D)) if re.match(r'(wind|chop|waves)-.*png|walls.bin',f)]
off=0;idx={};bl=b''
for f in names:
    b=open(D+f,'rb').read();idx[f]=[off,len(b)];off+=len(b);bl+=b
h=json.dumps(idx).encode();open(B+'pack.bin','wb').write(struct.pack('<I',len(h))+h+bl)
s=open(os.path.join(SITE, 'venues/3d/try.html'),encoding='utf-8').read()
s=s.replace('../weymouth/','venues/weymouth/').replace('href="venue3d.css"','href="venues/3d/venue3d.css"').replace('src="venue3d.js"','src="venues/3d/venue3d.js"')
s=re.sub(r"<!-- James's test page.*?-->\n",'',s)
shim='''<script>
{ // this copy keeps the wind and wave tables in one file (pack.bin); on the website they are separate files
  const real = window.fetch.bind(window);
  const pack = real('pack.bin').then(r => r.arrayBuffer()).then(b => { const n = new DataView(b).getUint32(0, true); return { b, at: 4 + n, idx: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) }; });
  window.fetch = async (u, o) => { const f = String(u.url || u).split('/').pop(), p = await pack, k = p.idx[f];
    return k ? new Response(p.b.slice(p.at + k[0], p.at + k[0] + k[1]), { headers: { 'Content-Type': f.endsWith('png') ? 'image/png' : 'application/octet-stream' } }) : real(u, o); };
}
</script>
'''
s=s.replace('<script type="module" src=',shim+'<script type="module" src=')
hot='''<script type="module">const h=self.claude?.hot,$=i=>document.getElementById(i),was={},t={},L=new Promise(r=>addEventListener('DOMContentLoaded',r)).then(()=>document.querySelectorAll('textarea').forEach(e=>{was[e.id]=e.value}));addEventListener('input',e=>{t[e.target.id]=1;h?.snapshot(()=>({_:Object.keys(t).filter(i=>i in was&&$(i)).map(i=>[i,was[i],$(i).value])}))},true);h?.ready(async d=>{await L;d._?.forEach(([i,a,b])=>{const e=$(i);if(e&&was[i]===a){e.value=b;e.dispatchEvent(new Event('input',{bubbles:true}))}})})</script>
'''
s=s.replace('</body>',hot+'</body>')
open(B+'index.html','w',encoding='utf-8',newline='\n').write(s)
