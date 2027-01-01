"""Resolve local and online titles to Bangumi subject IDs, keeping seasons distinct."""
from season_feed import load, norm, atomic, ROOT
import re,time,difflib,unicodedata,sys
import requests
DATA=ROOT/'research/bangumi-data.json'
def clean(s):
    s=unicodedata.normalize('NFKC',s).casefold()
    for i,c in enumerate('一二三四五六七八九十',1):
        s=s.replace('第'+c+'季',f'第{i}期')
    s=re.sub(r'(?:第|season\s*)(\d+)(?:期|季)?',r' \1 ',s)
    return norm(re.sub(r'\b(\d+)(?:st|nd|rd|th)\s+season\b',r'\1',s))
def index():
    data=load('research/bangumi-data.json')['items']
    db=[]
    for i in data:
        sid=next((s['id'] for s in i['sites'] if s['site']=='bangumi'),None)
        if not sid or not str(sid).isdigit():continue
        names={clean(t) for t in [i['title'],*i['titleTranslate'].get('zh-Hans',[])] if t}
        db.append((int(sid),i['begin'][:7],names,i['title'],i.get('officialSite','').rstrip('/')))
    groups=load('public/kaygez.json')+list(load('research/link-delta.json',{}).values())
    mapping=load('config/tv-map.json')
    for title,season in re.findall(r"'([^']+)':'(\d{4}-\d\d)'",(ROOT/'public/shelf.js').read_text(encoding='utf8')):
        groups.append(dict(title=title,season=season))
    feed=load('research/tracking-feed.json',{})
    groups+=feed.get('rows',[])
    assigned=load('config/bangumi-overrides.json',{})
    missing=[]
    month=lambda code:int(code[:4])*12+int(code[5:7]) if re.fullmatch(r'\d{4}-\d\d',code) else None
    for g in groups:
        title=g['title'];key=g['season']+'|'+title
        if key in assigned:continue
        jp=mapping.get(g.get('id',title),[None,None,''])[2]
        names={clean(t) for t in [title,jp,g.get('jp',''),g.get('alias','').split('『')[0]] if t.strip()}
        official=g.get('official','').rstrip('/')
        m=month(g['season'])
        choices=[r for r in db if m is None or (month(r[1]) and -1<=month(r[1])-m<=3)]
        hits={sid for sid,d,n,t,url in choices if names&n or (official and url==official)}
        if len(hits)==1:assigned[key]=hits.pop()
        elif '--audit' in sys.argv:
            opts=sorted(((max(difflib.SequenceMatcher(None,a,b).ratio() for a in names for b in n),sid,t) for sid,d,n,t,url in choices if n),reverse=True)
            missing.append((key,jp,opts[:2]))
    atomic(ROOT/'research/bangumi-index.json',assigned)
    if '--audit' in sys.argv:
        atomic(ROOT/'research/bangumi-missing.json',missing)
    print(len(assigned),'matches, missing',len({g['season']+'|'+g['title'] for g in groups}-set(assigned)))
def update():
    if not DATA.exists() or time.time()-DATA.stat().st_mtime>7*86400:
        r=requests.get('https://raw.githubusercontent.com/bangumi-data/bangumi-data/master/dist/data.json',timeout=18)
        r.raise_for_status()
        payload=r.json()
        if len(payload['items'])<8000:raise ValueError('Incomplete Bangumi index')
        atomic(DATA,payload)
    index()
if __name__=='__main__':index()
