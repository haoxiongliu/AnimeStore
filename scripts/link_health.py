"""Bounded rotating checks of previously indexed episodes."""
import json,subprocess,time
from season_feed import ROOT,load,atomic

def selection(catalog,active,health,now,limit=8):
    # Visit different titles and BVs before checking another P in the same BV.
    # Prioritize multi-P posts' first episode (lowest P) because a removed multi-P BV breaks an entire run.
    by_bv={}
    recent_bv={}
    recent_key={}
    bv_pages={}
    for key in sorted(active):
        g=catalog.get(key,{})
        for bv,p,cid,num,*_ in g.get('parts',[]):
            if num:bv_pages[bv]=bv_pages.get(bv,0)+1
    for key in sorted(active):
        g=catalog.get(key,{})
        for bv,p,cid,num,*_ in g.get('parts',[]):
            if not num:continue
            entry=health.get(f'{bv}:{p}',{})
            at=entry.get('at',0)
            recent_bv[bv]=max(at,recent_bv.get(bv,0))
            recent_key[key]=max(at,recent_key.get(key,0))
            retry=entry.get('state')=='suspect'
            if at and now-at<(3600 if retry else 86400)*1000:continue
            multi=bv_pages.get(bv,0)>1
            item=dict(key=key,bv=bv,p=p,cid=cid,num=num,canonical=bv in g.get('authors',{}),basic=bv in g.get('basic',[]))
            rank=(not retry,at,p if multi else -num,num)
            if bv not in by_bv or rank<by_bv[bv][0]:by_bv[bv]=(rank,item)
    choices=sorted(by_bv.values(),key=lambda v:(v[0][0],recent_bv[v[1]['bv']]>0,not (bv_pages.get(v[1]['bv'],0)>1),recent_bv[v[1]['bv']],recent_key[v[1]['key']],v[0]))
    picked=[]
    used=set()
    for rank,item in choices:
        if item['key'] not in used or not rank[0]:
            used.add(item['key'])
            picked.append(item)
    picked.extend(item for _,item in choices if item not in picked)
    return picked[:limit]

def verdict(prev,hd,basic):
    if hd=='ok':return 'ok'
    if basic=='ok':return 'basic'
    if hd=='missing' and basic in ('missing','short'):
        return 'unavailable' if prev in ('suspect','unavailable') else 'suspect'
    # A timeout, login prompt or rate limit cannot prove removal.
    return prev or 'unknown'

def check(catalog,active):
    path=ROOT/'research'/'link-health.json'
    health=load('research/link-health.json',{})
    now=int(time.time()*1000)
    batch=selection(catalog,active,health,now)
    results=[]
    if batch:
        run=subprocess.run(['node','server/check-links.mjs'],cwd=ROOT,timeout=58,check=True,
            input=json.dumps(batch),capture_output=True,encoding='utf8')
        results=json.loads(run.stdout)
    lookup={f"{v['bv']}:{v['p']}":v for v in batch}
    for result in results:
        ref=result['id']
        item=lookup[ref]
        st=verdict(health.get(ref,{}).get('state'),result['hd'],result['basic'])
        health[ref]=dict(**result,key=item['key'],num=item['num'],at=now,state=st)
    valid={f'{p[0]}:{p[1]}' for k in active for p in catalog.get(k,{}).get('parts',[])}
    health={k:v for k,v in health.items() if k in valid}
    atomic(path,health)
    flagged=[v for v in health.values() if v['state'] in ('suspect','unavailable')]
    return dict(checked=len(results),uncertain=sum(r['hd']=='unknown' or r['basic']=='unknown' for r in results),flagged=flagged)
