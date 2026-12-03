"""Load qualifier event results: per event id and rig -> list of sailors with overall place."""
import re,glob,os,sys
sys.path.insert(0,os.path.dirname(__file__)); import sw
ROOT=os.path.join(os.path.dirname(__file__),'..','events')
def norm(n):
    import unicodedata
    n=unicodedata.normalize('NFKD',n).encode('ascii','ignore').decode().lower().replace('-',' ').replace("'",'')
    n=re.sub(r'[^a-z0-9 ]','',n); return ' '.join(n.split())
def file_ids(fn):
    b=os.path.basename(fn)
    m=re.search(r'(20\d\d)(\d\d)(\d\d)_',b) or re.search(r'_(\d\d)(\d\d)(\d\d)_',b)
    if m: y=int(m.group(1)) if len(m.group(1))==4 else 2000+int(m.group(1)); date=f'{y}-{m.group(2)}-{m.group(3)}' if len(m.group(1))==4 else f'{y}-{m.group(2)}-{m.group(3)}'
    else:
        y=int(re.search(r'(20\d\d)',b).group(1)); date=None
    if re.search(r'Winter|Youth_Open_QMSC',b,re.I): kind='WT'
    elif re.search(r'Inland',b,re.I): kind='INL'
    elif re.search(r'Nationals|Championships|nationals_\d|20\d\dILCA',b,re.I): kind='NAT'
    else:
        k=re.search(r'_(?:NO|Q|National_Open_)(\d)',b); kind='Q'+k.group(1) if k else '?'
    rigs=[r for r in '467' if re.search(r'ILCA_?'+r+r'(?!\d)',b) or re.search(r'ILCA_?\d?_?'+r,b.split('ILCA',1)[-1] if 'ILCA' in b else '')]
    return y,kind,date
def rig_of_table(name,fn):
    m=re.search(r'ILCA ?([467])',name)
    if m: return m.group(1)
    b=os.path.basename(fn)
    found=re.findall(r'ILCA_?([467])(?![\d])',b)
    if len(set(found))==1: return found[0]
    return None
def finished_any(row,heads):
    for h in heads:
        if re.fullmatch(r'[A-Z]{0,2}\d+',h) and h not in ('Total','Nett'):
            s=sw.score(row.get(h,''))
            if s[0] is not None and s[1] in ('',): return True
    return False
def place(rk):
    m=re.match(r'(\d+)',rk or ''); return int(m.group(1)) if m else None
_cache=None
_ages=None
def age_index():
    """birth-year estimates from every event: key -> list of (year - sailing age)"""
    global _ages
    if _ages is None:
        _ages={}
        for (y,k,rig),e in load().items():
            for r in e['rows']:
                try:
                    a=int(r['age'])
                    if 6<a<90: _ages.setdefault(r['key'],[]).append(y-a)
                except: pass
    return _ages
def load():
    """returns {(year,kind,rig): {'file':..,'rows':[{name,id,place,finished,nett}], 'date':..}}"""
    global _cache
    if _cache: return _cache
    out={}
    for fn in sorted(glob.glob(os.path.join(ROOT,'*.htm'))):
        y,kind,date=file_ids(fn)
        d=sw.parse(sw.read(fn))
        for t in d['tables']:
            rig=rig_of_table(t['name'],fn)
            if not rig: continue
            key=(y,kind,rig)
            e=out.setdefault(key,{'file':os.path.basename(fn),'date':date,'tables':[],'rows':[]})
            e['tables'].append(t['name'])
            for r in t['rows']:
                nm=r.get('HelmName') or r.get('Helm') or r.get('Name') or r.get('Sailor') or r.get('Saillor') or ''
                nett=sw.score(r.get('Nett',''))[0]
                e['rows'].append({'name':nm,'key':norm(nm),'id':(r.get('World Sailing number') or r.get('World Sailing Number') or r.get('HelmId') or r.get('ISAF No') or r.get('Sail number') or ''),
                    'place':place(r.get('Rank')),'nett':nett,'finished':finished_any(r,t['heads']),'table':t['name'],
                    'sex':(r.get('Gender') or r.get('HelmSex') or r.get('Sex') or ''),'age':r.get('Sailing Age') or r.get('Age') or r.get('Helm Age') or '','agecat':r.get('Age Category') or r.get('Age Grp') or r.get('HelmAgeGroup') or r.get('Age group') or r.get('Age Group') or ''})
    # multi-table files: gold/silver flights whose ranks restart -> offset; gender/men/women splits keep own ranks
    for key,e in out.items():
        names=e['tables']
        if len(names)>1 and not all(re.search(r'Gender|Women|Men',n) for n in names):
            off=0
            for n in names:
                rs=[r for r in e['rows'] if r['table']==n]
                ps=[r['place'] for r in rs if r['place']]
                if ps and min(ps)==1 and off: 
                    for r in rs:
                        if r['place']: r['place']+=off
                off=max([r['place'] or 0 for r in rs]+[off])
        elif len(names)>1:
            e['split']=True
    _cache=out; return out
def overall_scores(e):
    """overall place with ties averaged (A8-style averaging of tied places)"""
    rows=e['rows']; by={}
    for r in rows: by.setdefault((r['table'] if e.get('split') else '',r['place']),[]).append(r)
    res={}
    for (tb,p),rs in by.items():
        if p is None: continue
        avg=p+(len(rs)-1)/2
        for r in rs:
            res[r['key']]=avg
            i=wsid(r['id'])
            if i: res['#'+i]=avg
    return res
def wsid(x):
    x=(x or '').upper().replace(' ','')
    return x if re.fullmatch(r'[A-Z]{3}[A-Z]{1,4}\d+',x) else ''
import difflib
def lookup(sc,key,id_):
    r=_lookup(sc,key,id_)
    if r is not None: return r
    names=[k for k in sc if not k.startswith('#')]
    ck=key.replace(' ','')
    for k in names:
        if k.replace(' ','')==ck: return sc[k]
    m=difflib.get_close_matches(key,names,n=2,cutoff=0.85)
    if len(m)==1 or (len(m)==2 and difflib.SequenceMatcher(None,key,m[0]).ratio()-difflib.SequenceMatcher(None,key,m[1]).ratio()>0.05):
        # require same first letter of surname
        if m[0].split()[-1][:1]==key.split()[-1][:1]: return sc[m[0]]
    return None
def _lookup(sc,key,id_):
    i=wsid(id_)
    if i and '#'+i in sc: return sc['#'+i]
    if i and any(k.startswith('#') for k in sc) and key in sc:
        return sc[key]  # id not present in event; fall back to name
    return sc.get(key)
if __name__=='__main__':
    for k,e in sorted(load().items()):
        fin=sum(r['finished'] for r in e['rows'])
        print(k,e['date'],len(e['rows']),'fin',fin,e['tables'],e['file'][:50])
