"""Build the online shelf from public Bilibili archive snapshots. No credentials."""
from pathlib import Path
import json,re,hashlib,os,tempfile
root=Path(__file__).resolve().parent.parent
data=root/'research'
def read(p):return json.loads(p.read_text(encoding='utf8'))
uploads=read(data/'uploads.json')
seasons=read(data/'all-series.json')
fall=read(root/'public/fall.json')
def key(s):
 return re.sub(r'(?:全|第)\d+(?:[~～-]\d+)?话|[『』 ]|周更|简中|先行(?:放送|版|公开)?','',s)
def title(s):
 return re.sub(r'^(?:\d+ |[/ ]+)|\s+(?:超清中字|周更|先行(?:放送|版|公开)?)$','',re.sub(r'(?:全|第)\d+(?:[~～-]\d+)?话|[『』]|(?:\d+~\d+话?)?(?:超清中字|简中)/?|周更|先行(?:放送|版|公开)?','',s).strip()).strip()
def catalog_group(name,q):
 group={'title':name,'season':q,'items':{}}
 groups.append(group)
 return group
def add(g,bv,caption,cover,date,pages):
 if bv in g['items'] and len(g['items'][bv][3])>=len(pages):return
 assert re.fullmatch(r'BV\w{10}',bv)
 g['items'][bv]=(caption,cover,date,pages)
def short(i):return key(uploads[i]['title'])
bytitle={};bybv={};groups=[]
for t in fall:
 if not t.get('links'):continue
 g=catalog_group(t['title'],'2026-10')
 g['alias']=t['jp']
 for caption,bv in t['links']:bybv[bv]=g;bytitle[key(caption)]=g
for i,v in enumerate(seasons):
 if i in [0,1,5]:continue
 m=v['meta']; name=m['title'].strip('『』')
 q='2026-07' if i<=31 else '2026-04' if i<=65 else '2026-01' if i<=96 else '2025-10' if i<=119 else '2025-07' if i<=131 else '2025-04'
 if i in [3,4,7,14,17,23]:q='2026-04'
 if i in [97,99,100,111]:q='2025-07'
 if i in [104,121,128,131]:q='2025-04'
 if i==130:q='2024-07'
 if i in [137,138]:q='2024-01'
 if i in [140,142]:q='2024-10'
 if i==3:q='2023-04'
 if i==76:q='2025-10'
 if i==13:name='大小姐才不会玩格斗游戏'
 if i==38:name='上伊那牡丹，醉姿如百合'
 if i==9:name='GROW UP SHOW ～向日葵马戏团～'
 g=catalog_group(name,q)
 g['sid']=m['season_id']
 bytitle[key(m['title'])]=g
 p=data/'season_cache'/str(m['season_id'])
 arcs=read(p)['archives'] if p.exists() else v['archives']
 for a in arcs:
  bv=a['bvid']; caption=a['title']
  bybv[bv]=g;bytitle[key(caption)]=g
  pg=data/'season_cache'/bv
  pages=read(pg) if pg.exists() else []
  add(g,bv,caption,a['pic'],a['pubdate'],pages)
 if len(arcs)<m['total']:g['partial']=True
# Fix alternate published titles of the same online series only.
for i,j in [(471,570),(495,490),(619,592),(709,701),(627,618)]:
 if short(j) in bytitle:bytitle[short(i)]=bytitle[short(j)]
quarters={'2026-07':[77,425,472,482,483,484,485,490,491,495,500,510,512,549,557,567],
 '2026-04':[471,503,522,553,602,605,619],'2026-01':[6,601,618,627,637,656],
 '2025-10':[554,604,658,661,666,671,673,679],'2025-07':[651,701,708,709],'2025-04':[692,722,735,739],
 '2025-01':[416,664,724,742,743,744],'special':[60,95,563,672],
 '2024-07':[663,715],'2024-04':[738,745,751],'2024-01':[719,721,747],
 '2023-10':[746],'2023-07':[711,741],'2023-04':[662,714,749,750],'2023-01':[748],
 '2022-10':[725],'2022-07':[693],'2019-07':[716],'2018-07':[740]}
for i,v in enumerate(uploads):
 k=short(i);bv=v['bv_id']
 g=bybv.get(bv) or bytitle.get(k)
 if not g:
  q=next((q for q,indices in quarters.items() if i in indices),'earlier')
  g=catalog_group(title(v['title']),q)
  bytitle[k]=g
  if i==490:bytitle[short(495)]=g
  if i==618:bytitle[short(627)]=g
  if i==701:bytitle[short(709)]=g
 add(g,bv,v['title'],v['cover'],v['pubtime'],v['pages'])
def discover_parts():
 """Only request a missing multi-part listing, never whole seasons of single-episode uploads."""
 candidates={}
 for g in groups:
  for bv,(text,pic,date,pages) in g['items'].items():
   if not pages:
    candidates[bv]={'title':text,'season':g['season'],'date':date}
 for v in seasons:
  sid=v['meta']['season_id']
  cache=data/'season_cache'/str(sid)
  for a in (read(cache)['archives'] if cache.exists() else v['archives']):
   bv=a['bvid']
   if bv in candidates and (a.get('duration',0)>3600 or re.search(r'全[0-9一二三四五六七八九十]+[话季]|[0-9][~～-][0-9]',a['title'])):
    candidates[bv]['long']=True
 return {bv:v for bv,v in candidates.items() if v.get('long')}

pending=discover_parts()
# These multi-P posts still had holes after also checking KAYGEZ's single uploads.
for bv in ['BV1J2nA6cEGd','BV1CAx76sEai','BV1FixX6SELA']:
 if bv in bybv and bv in bybv[bv]['items']:
  v=bybv[bv]['items'][bv]
  pending[bv]={'title':v[0],'season':'2026-10','date':v[2],'recheck':True}
def apply_parts():
 for g in groups:
  for bv,(text,pic,date,pages) in g['items'].items():
   cache=data/'tikhub_parts'/(bv+'.json')
   if not cache.exists():continue
   parts=read(cache)
   # Keep earlier episode labels when the new listing only has generic titles.
   known={p.get('cid',p.get('id')):p.get('part',p.get('title','')) for p in pages}
   if parts and known.keys() <= {p['cid'] for p in parts}:
    for p in parts:
     if p['cid'] in known and re.fullmatch(r'(?:第)?[（(]?\d{1,3}[)）]?(?:话)?',known[p['cid']].strip()):
      p['part']=known[p['cid']]
    g['items'][bv]=(text,pic,date,parts)
    g['checked']=True
   pending.pop(bv,None)

apply_parts()
def pack(g):
 g['title']=re.sub(r'^1~\d+\s*|\s+1~\d+$','',g['title'])
 items=g.pop('items');nums={};other=[];split={}
 for bv,(text,pic,date,pages) in items.items():
  if len(pages)>1:
   for p in pages:
    label=p.get('part',p.get('title','')).strip()
    if label in ['(周更)','周更','（周更）']:continue
    cid=p.get('cid',p.get('id'))
    # The complete five-season upload uses absolute numbering, unlike the season's own posts.
    if bv=='BV1ewojBLEyD':
     other.append([bv,p['page'],cid,None,'P'+str(p['page'])+' · 全五季合辑'])
     continue
    section=re.fullmatch(r'[（(]?(\d{1,3})\.(\d{1,2})[）)]?',label)
    if section and g.get('checked'):
     n,k=map(int,section.groups())
     split.setdefault((n,k),[bv,p['page'],cid,None,f'第 {n} 话 · 分段 {k}'])
     continue
    hit=re.fullmatch(r'(?:第)?[（(]?(\d{1,3})[)）]?(?:话|集)?',label)
    if not hit and g.get('checked'):hit=re.search(r'第(\d{1,3})[话集]$',label)
    if re.search(r'先行',label):
     m=re.search(r'第\s*(\d{1,3})\s*[话集]',label)
     other.append([bv,p['page'],cid,None,f'先行 · 第 {int(m[1])} 话' if m else '先行'])
     continue
    item=[bv,p['page'],cid,int(hit[1]) if hit else None]
    if hit:nums[int(hit[1])]=item
    else:other.append(item+['P'+str(p['page'])+' · '+label[:20]])
  else:
   hit=re.search(r'第(\d{1,3})话',text)
   if re.search(r'先行',text):
    tag=f'先行 · 第 {int(hit[1])} 话' if hit else '先行'
    other.append([bv,1,pages[0].get('cid',pages[0].get('id')) if pages else None,None,tag])
   elif hit:
    n=int(hit[1]); nums.setdefault(n,[bv,1,pages[0].get('cid',pages[0].get('id')) if pages else None,n])
   else:other.append([bv,1,pages[0].get('cid',pages[0].get('id')) if pages else None,None,text.strip('『』')])
 if nums:other=[x for x in other if (g.get('checked') and len(items[x[0]][3])>1) or (x[0] not in [v[0] for v in nums.values()] and not re.search(r'(?:全\d+话|第1~)',x[4]))]
 ordered={(n,0):part for n,part in nums.items()}
 ordered.update({nk:part for nk,part in split.items() if nk[0] not in nums})
 parts=[ordered[nk] for nk in sorted(ordered)]+other
 if not parts:parts=[[next(iter(items)),1,None,None,'正片']]
 g['parts']=parts
 g['id']='k'+hashlib.sha1((str(g.get('sid') or g['title'])).encode()).hexdigest()[:14]
 g['date']=max(x[2] for x in items.values())*1000
 g['cover']=items[parts[0][0]][1].replace('http:','https:')
 assert re.fullmatch('https://i[012][.]hdslb[.]com/bfs/[^?]+',g['cover'])
 g['alias']=g.get('alias','')+' '+next(iter(items.values()))[0]
for g in groups:pack(g)
assert len(set(g['id'] for g in groups))==len(groups)
def publish(destination=root/'public/kaygez.json'):
 payload=json.dumps(groups,ensure_ascii=False,separators=(',',':'))
 with tempfile.NamedTemporaryFile('w',dir=destination.parent,encoding='utf8',delete=False) as tmp:
  tmp.write(payload)
 try:os.replace(tmp.name,destination)
 finally:Path(tmp.name).unlink(missing_ok=True)

if __name__=='__main__':
 publish()
 print(len(groups),sum(len(g['parts']) for g in groups),'pending:',len(pending))


