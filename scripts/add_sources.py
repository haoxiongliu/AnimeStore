"""Import reviewed Bilibili episodes. Input is a JSON list of records with
key (season|title), bv, author, published (epoch ms), pages (actual count),
episodes ([[episode number, P number], ...]), optional cover and firstSeen (ms).
For a split episode supply segment "上" or "下" on the respective records.
Set basic to true for individual posts only playable in the standard embed.
Existing links take priority unless replaces lists the exact failed links as
[[episode number, old BV, old P], ...]. Keep the original playback IDs.
"""
import hashlib, json, re, sys, time
if sys.platform=='win32':import msvcrt
else:import fcntl
from pathlib import Path
from refresh import DATA, active_keys, atomic, completion, identity, load

def merge_verified(records, catalog, active, edits, now):
    owners={(part[0],part[1]):key for key,g in catalog.items() for part in g.get('parts',[])}
    added=0
    for row in records:
        key,bv,author,stamp,count=(row[k] for k in ('key','bv','author','published','pages'))
        if key not in active or key not in catalog:
            raise ValueError('Missing or inactive title '+key)
        if not (re.fullmatch(r'BV[A-Za-z0-9]{10}',bv) and author.strip() and 0<len(author)<=100 and
                isinstance(stamp,int) and 1200000000000<stamp<=now and isinstance(count,int) and count>0):
            raise ValueError(bv)
        g=catalog[key]
        if 'parts' not in g:
            cover=row.get('cover','/logo.svg')
            if cover!='/logo.svg' and not re.fullmatch(r'https://(?:i\d+\.hdslb\.com|lain\.bgm\.tv)/[\w./-]+',cover):
                raise ValueError(cover)
            g=dict(title=g['title'],season=g['season'],alias=g.get('jp',''),cover=cover,
                   id='k'+hashlib.sha256(key.encode()).hexdigest()[:14],date=0,parts=[])
        parts=list(g['parts'])
        ids=dict(g.get('playbackIds',{}))
        replaces={ep:(old,p) for ep,old,p in row.get('replaces',[])}
        if not set(replaces)<={ep for ep,p in row['episodes']}:raise ValueError('Missing replacement')
        segment=row.get('segment','')
        if segment not in ('','上','下'):raise ValueError(segment)
        new=set()
        for ep,page in row['episodes']:
            if not (type(ep)==type(page)==int and 0<ep<10000 and 1<=page<=count):
                raise ValueError((ep,page))
            existing=[p for p in parts if p[3]==ep]
            if ep in replaces:
                old,oldpage=replaces[ep]
                if len(existing)!=1 or tuple(existing[0][:2])!=(old,oldpage) or (segment and segment!='上'):
                    raise ValueError('Source changed or ambiguous')
                ids[f'{bv}:{page}']=ids.pop(f'{old}:{oldpage}',f"{g['id']}-{old}-{oldpage}")
                parts.remove(existing[0])
                existing=[]
            if existing and (not segment or any(len(p)<5 or p[4] not in ('上','下') or p[4]==segment for p in existing)):continue
            if (bv,page) in owners:raise ValueError((bv,page,'already used'))
            parts.append([bv,page,None,ep]+([segment] if segment else []))
            new.add(ep)
            owners[bv,page]=key
            added+=1
        if not new:continue
        seen=row.get('firstSeen',now if bv in g.get('posts',{}) else stamp)
        if not stamp<=seen<=now:raise ValueError(seen)
        dates={**g.get('seen',{}),**{str(ep):seen for ep in new-set(replaces)}}
        basic=g.get('basic',[])+([bv] if row.get('basic') else [])
        edits[key]=catalog[key]={**g,'parts':sorted(parts,key=lambda p:(p[3] or 10000,len(p)>4 and p[4]=='下')),
            'basic':basic,
            'authors':{**g.get('authors',{}),bv:author},'posts':{**g.get('posts',{}),bv:[stamp,count]},
            'date':max(g['date'],seen) if new-set(replaces) else g['date'],'seen':dates,'playbackIds':ids}
    return added

def apply(records):
    with (DATA/'refresh.lock').open('a+b') as lock:
        if sys.platform=='win32':msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        else:fcntl.flock(lock.fileno(),fcntl.LOCK_EX|fcntl.LOCK_NB)
        feed=load('research/tracking-feed.json')
        edits=load('research/link-delta.json',{})
        decisions=load('subscriptions.json',{})
        completed=set(load('research/completed.json',{}))
        active=active_keys(feed,decisions)
        replaced_by_key={}
        for row in records:
            replaced_by_key.setdefault(row['key'],set()).update(ep for ep,_,_ in row.get('replaces',[]))
        for row in records:
            if row['key'] in completed:
                eps={ep for ep,_ in row['episodes']}
                rep=replaced_by_key.get(row['key'],set())
                if not rep or not eps<=rep:
                    raise ValueError('Completed title only allows replacing existing episodes')
        catalog={identity(g):g for g in feed['rows']+load('public/kaygez.json')}
        catalog.update(edits)
        added=merge_verified(records,catalog,active,edits,int(time.time()*1000))
        for g in edits.values():
            for p in g['parts']:
                if len(p)>4 and p[4] in ('上','下'):
                    segments={x[4] for x in g['parts'] if len(x)>4 and x[3]==p[3]}
                    if segments!={'上','下'}:raise ValueError('Incomplete split episode')
        if added:
            atomic(DATA/'link-delta.json',edits)
            atomic(DATA/'completed.json',completion(feed,edits,decisions,time.time()))
            report=load('research/refresh-status.json',{'errors':[]})
            atomic(DATA/'refresh-status.json',{**report,'at':int(time.time()*1000),'added':added})
        return added

if __name__=='__main__':
    print('Added',apply(json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))))
