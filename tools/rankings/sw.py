"""Parse Sailwave HTML results pages into tables."""
import re, html as H
def clean(s):
    s=re.sub(r'<br\s*/?>',' ',s); s=re.sub(r'<[^>]+>','',s)
    return re.sub(r'\s+',' ',H.unescape(s)).strip()
def parse(text):
    out={'title':'','tables':[]}
    m=re.search(r'<h1>(.*?)</h1>',text,re.S); out['title']=clean(m.group(1)) if m else ''
    m=re.search(r'<h3 class="seriestitle">(.*?)</h3>',text,re.S); out['asof']=clean(m.group(1)) if m else ''
    # summary tables preceded by h3 summarytitle
    for tm in re.finditer(r'(?:<h3 class="summarytitle"[^>]*>(.*?)</h3>\s*)?(?:<div class="caption summarycaption">(.*?)</div>\s*)?<table class="summarytable".*?</table>',text,re.S):
        blk=tm.group(0)
        heads=[clean(h) for h in re.findall(r'<th[^>]*>(.*?)</th>',blk,re.S)]
        rows=[]
        for rm in re.finditer(r'<tr class="[^"]*summaryrow[^"]*">(.*?)</tr>',blk,re.S):
            cells=[clean(c) for c in re.findall(r'<td[^>]*>(.*?)</td>',rm.group(1),re.S)]
            rows.append(dict(zip(heads,cells)))
        out['tables'].append({'name':clean(tm.group(1) or ''),'caption':clean(tm.group(2) or ''),'heads':heads,'rows':rows})
    return out
def score(cell):
    """'(56 DNC)' -> (56.0,'DNC',True); '14.4 RDGz' -> (14.4,'RDGZ',False)"""
    c=cell.strip(); disc=c.startswith('(')
    c=c.strip('()[] ')
    m=re.match(r'(-?[\d.]+)\s*([A-Za-z]*)',c)
    if not m: return (None,c,disc)
    return (float(m.group(1)),m.group(2).upper(),disc)
def read(path):
    b=open(path,'rb').read()
    try: return b.decode('utf-8')
    except UnicodeDecodeError: return b.decode('cp1252',errors='replace')
