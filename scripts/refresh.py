"""Only add unambiguous episode links. Manual and morning checks share a lock."""
import hashlib, sys
if sys.platform=='win32':import msvcrt
else:import fcntl
from collections import defaultdict
from datetime import datetime
import time,re,requests,json
import tv_schedule as tv
from season_feed import load, prepare, build, discover, norm, ROOT, JST, atomic

UID=690151424
DATA=ROOT/'research'
def identity(g):
    return g['season']+'|'+g['title']

def active_keys(feed, decisions):
    return (set(feed['automatic'])-set(decisions))|{key for key,v in decisions.items() if v=='following'}

def complete(rows, available, totals, now):
    # https://docs.cal.syoboi.jp/spec/proginfo-flag/  0x04 = final, 0x08 = rerun
    numbers={r[0] for r in rows}
    finals={r[0] for r in rows if len(r)>=5 and r[4]&4 and r[1]+r[3]<=now}
    if len(numbers)<2 or finals!={max(numbers)}:return
    start,end=min(numbers),max(numbers)
    if len(numbers)!=end-start+1:return
    premiere=min(r[1] for r in rows if r[0]==end)
    if not any(len(r)>=5 and r[0]==end and r[1]==premiere and r[4]&4 and r[1]+r[3]<=now for r in rows):return
    if any(n not in {r[0] for r in rows if r[1]+r[3]<=now} for n in numbers):return
    # Either season-relative numbering (1..12) or the original TV range (49..60).
    if start==2 and not totals:return
    if totals and totals!={len(numbers)}:return
    if available not in (numbers,set(range(1,len(numbers)+1))):return
    return dict(count=len(numbers),start=start,end=end)

def completion(feed, edits, decisions, now):
    catalog={identity(g):g for g in load('public/kaygez.json')}
    catalog.update(edits)
    # New seasonal sources have playback IDs, but the calendar uses the original Japanese key.
    groups={identity(g):g for g in feed['rows']}
    for k,g in catalog.items():
        groups[k]={**groups.get(k,{}),**g}
    posts={x['bv_id']:x['title'] for x in load('research/uploads.json')}
    posts.update({bv:x['title'] for bv,x in load('research/recent-posts.json',{}).items()})
    local=load('research/local-episodes.json',{})
    if abs(now-local.get('at',0))>600:local={}
    results={}
    for k in active_keys(feed,decisions):
        g=groups.get(k)
        if not g:continue
        ref=tv.mapping.get(g.get('id')) or tv.mapping.get(g.get('tvKey')) or tv.mapping.get(g['title'])
        if not ref:continue
        tid=ref[0]
        rows=list(load(f'research/tv-schedule/{tid}.json',{'items':{}})['items'].values())
        parts=g.get('parts',[])
        available={p[3] for p in parts if p[3] is not None}
        available.update(local.get('episodes',{}).get(k,[]))
        totals={int(n) for bv in {p[0] for p in parts} for n in re.findall(r'全\s*(\d+)\s*[集话]',posts.get(bv,''))}
        result=complete(rows,available,totals,now)
        if result:results[k]=dict(tid=tid,**result)
    return results

def short(title):
    m=re.search(r'『([^』]+)』',title)
    text=re.sub(r'^(全|第)\d+话\s*','',m[1]) if m else title
    return norm(re.sub(r'\s*先行(?:放送|版|公开)?\s*$','',text))

def is_special(part):
    return part[3] is None and len(part)>=5 and bool(re.match(r'^(?:先行|特别篇|SP|OVA)(?:\s*·|$)',str(part[4])))

def episodes(x):
    title_preview=bool(re.search(r'先行',x['title']))
    for p in x['pages']:
        if p.get('duration',0)<150:continue
        label=p['title'].strip()
        m=re.search(r'第\s*([0-9]+)\s*[话集]',label) or re.fullmatch(r'[(（]?(\d+)[）)]?',label)
        if not m and len(x['pages'])==1:m=re.search(r'第\s*([0-9]+)\s*[话集]',x['title'])
        preview=bool(re.search(r'先行',label)) or (len(x['pages'])==1 and title_preview)
        if preview and p['id'] and p['page']:
            tag=f'先行 · 第 {int(m[1])} 话' if (m and 0<int(m[1])<10000) else '先行'
            yield [x['bv_id'],int(p['page']),int(p['id']),None,tag]
        elif m and 0<int(m[1])<10000 and p['id'] and p['page']:
            yield [x['bv_id'],int(p['page']),int(p['id']),int(m[1])]

def merge(feed,posts,edits,decisions):
    rules=load('config/collections.json')
    base={identity(g):g for g in load('public/kaygez.json')}
    base.update(edits)
    allgroups={identity(g):g for g in feed['rows']}
    allgroups.update(base)
    for key,status in decisions.items():
        if '|' in key and status=='following' and key not in allgroups:
            season,title=key.split('|',1)
            allgroups[key]=dict(season=season,title=title)
    active=active_keys(feed,decisions)-set(feed.get('completed',{}))
    owners={p[0]:k for k,g in base.items() for p in g['parts']}
    names=defaultdict(set)
    for k,g in allgroups.items():
        for name in [g['title'],g.get('jp',''),*rules['aliases'].get(k,[])]:
            if name:names[norm(name)].add(k)
        for name in re.findall(r'『[^』]+』',g.get('alias','')):names[short(name)].add(k)
    for x in load('research/uploads.json'):
        owner=owners.get(x['bv_id'])
        if owner:names[short(x['title'])].add(owner)
    added=0
    for x in posts:
        bv=x['bv_id']
        if not re.fullmatch('BV[0-9a-zA-Z]{10}',bv) or x['upper']['mid']!=UID:continue
        key=owners.get(bv)
        if not key:
            matches=names[short(x['title'])]
            if len(matches)!=1:continue
            key=next(iter(matches))
        if key not in active:continue
        g=allgroups[key]
        parts=list(g.get('parts',[]))
        known={p[3] for p in parts if p[3] is not None}
        if parts and not known and not all(is_special(p) for p in parts):continue
        # Use previously verified episode offsets for numbered sequel collections.
        raw=list(episodes(x))
        refs={(p[0],p[1]):p[3] for p in parts}
        offsets={refs[(bv,p[1])]-p[3] for p in raw if p[3] is not None and refs.get((bv,p[1])) is not None}
        if len(offsets)>1:continue
        offset=next(iter(offsets),0)
        for part in raw:
            if (bv,part[1]) in refs:continue
            if part[3] is None:
                if is_special(part):
                    parts.append(part)
                    refs[(bv,part[1])]=None
                    added+=1
                continue
            part[3]+=offset
            if part[3] in known or part[3]<1:continue
            if known and part[3]>max(known)+1:continue
            parts.append(part)
            refs[(bv,part[1])]=part[3]
            known.add(part[3])
            added+=1
        if len(parts)==len(g.get('parts',[])):continue
        if key not in base:
            cover=x['cover'].replace('http://','https://')
            if not re.match(r'https://i\d+\.hdslb\.com/',cover):cover='/logo.svg'
            g=dict(title=g['title'],season=g['season'],alias=g.get('jp',''),cover=cover,
                   id='k'+hashlib.sha256(key.encode()).hexdigest()[:14],date=0)
        edits[key]=base[key]=allgroups[key]={**g,'parts':sorted(parts,key=lambda p:(0,p[3]) if p[3] is not None else (1,0)),'date':max(g['date'],x['pubtime']*1000)}
    return added

def fetch(cursor=None):
    params={'type':1,'biz_id':UID,'ps':20}
    if cursor:params.update(oid=cursor['id'],otype=cursor['type'])
    r=requests.get('https://api.bilibili.com/x/v2/medialist/resource/list',
        params=params,
        headers={'User-Agent':'AnimeStore/1.0','Referer':f'https://space.bilibili.com/{UID}/video'},timeout=(6,16))
    r.raise_for_status()
    data=r.json()
    if data.get('code')!=0 or not data.get('data',{}).get('media_list'):raise ValueError('Bilibili feed unavailable')
    return data['data']['media_list'],data['data'].get('has_more')

def recent(cached,errors):
    # Stop when the page overlaps the last successful check. Never crawl the whole account.
    since=max((x['pubtime'] for x in cached.values()),default=0)
    posts=[]
    for _ in range(5):
        if posts:time.sleep(1.8)
        try:page,more=fetch(posts[-1] if posts else None)
        except Exception:
            if not posts:raise
            break
        if posts and page[-1]['id']==posts[-1]['id']:break
        posts.extend(page)
        if not more or not since or min(x['pubtime'] for x in page)<=since:return posts
    errors.append('较早投稿')
    return posts

def run(offline=False):
    now=datetime.now(JST)
    errors=[]
    if not offline:
        try:discover(now)
        except Exception as err:
            errors.append('季度片单')
            print('Kansou:',type(err).__name__,file=sys.stderr)
    rows=prepare(now)
    decisions=load('subscriptions.json',{})
    keys={g['id']:identity(g) for g in load('public/kaygez.json')}
    keys.update({g.get('tvKey',g['title']):identity(g) for g in rows})
    skip={v[0] for k,v in tv.mapping.items() if decisions.get(keys.get(k)) in ('paused','dropped','done')}
    try:tv.update(offline,skip)
    except Exception as err:
        errors.append('电视时间表')
        print('TV:',type(err).__name__,file=sys.stderr)
    feed=build(rows,now)
    edits=load('research/link-delta.json',{})
    feed['completed']=completion(feed,edits,decisions,time.time())
    if offline:
        atomic(DATA/'completed.json',feed['completed'])
        return
    added=0
    try:
        cached=load('research/recent-posts.json',{})
        active=active_keys(feed,load('subscriptions.json',{}))-set(feed['completed'])
        posts=recent(cached,errors) if active else []
        cached.update({x['bv_id']:x for x in posts})
        cached=dict(sorted(cached.items(),key=lambda kv:kv[1]['pubtime'],reverse=True)[:300])
        atomic(DATA/'recent-posts.json',cached)
        if active:
            added=merge(feed,reversed(list(cached.values())),edits,load('subscriptions.json',{}))
        if added:atomic(DATA/'link-delta.json',edits)
    except Exception as err:
        errors.append('B 站投稿')
        print('Bilibili:',type(err).__name__,file=sys.stderr)
    decisions=load('subscriptions.json',{})
    finished=completion(feed,edits,decisions,time.time())
    atomic(DATA/'completed.json',finished)
    audit={}
    try:
        from link_health import check
        catalog={identity(g):g for g in load('public/kaygez.json')}
        catalog.update(edits)
        audit=check(catalog,active_keys(feed,decisions))
    except Exception as err:
        errors.append('旧链接复查')
        print('Bilibili check:',type(err).__name__,file=sys.stderr)
    try:
        import bangumi_index
        bangumi_index.update()
    except Exception as err:
        errors.append('Bangumi 条目')
        print('Bangumi:',type(err).__name__,file=sys.stderr)
    report=dict(at=int(time.time()*1000),added=added,errors=errors,audit=audit)
    atomic(DATA/'refresh-status.json',report)
    print(json.dumps(report,ensure_ascii=False))
    return errors

if __name__=='__main__':
    with (DATA/'refresh.lock').open('a+b') as lock:
        try:
            if sys.platform=='win32':msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
            else:fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        except OSError:sys.exit('Already running')
        sys.exit(1 if run('--offline' in sys.argv) else 0)


