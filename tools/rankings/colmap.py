import re
def col_event(label, rig):
    """map ladder column label -> (year, kind) or None"""
    l=label.replace("'",' ').strip()
    m=re.match(r'\s*(20)?(\d\d)\s+(.*)',l)
    if not m:
        return None
    y=2000+int(m.group(2)); rest=m.group(3)
    if re.search(r'Inland',rest,re.I): return (y,'INL')
    if re.search(r'Winter Trophy',rest,re.I): return (y,'WT')
    if re.search(r'Youth Nats|Winter|Welsh|Youth RLYC|Youth Open',rest,re.I): return (y,'OTHER:'+rest)
    if re.search(r'Nat',rest,re.I): return (y,'NAT')
    k=re.search(r'\b(?:NO|Q|O)(\d)',rest)
    if k: return (y,'Q'+k.group(1))
    return (y,'OTHER:'+rest)
