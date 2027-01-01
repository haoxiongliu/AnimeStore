"""Kansou season rows, curated title mappings, and automatic TV subscriptions."""
import html, re, time, unicodedata, json, statistics
from datetime import datetime
from xml.etree import ElementTree as ET
import requests
from tv_schedule import ROOT, JST, atomic, mapping, as_time, earliest

def load(file, default=None):
    path=ROOT/file
    return json.loads(path.read_text(encoding='utf8')) if path.exists() else default

def norm(s):
    return re.sub(r'[\W_]+','',unicodedata.normalize('NFKC',s).casefold())

def quarter(now):
    return f'{now.year}-{1+3*((now.month-1)//3):02}'

def parse(text,season):
    year,month=season.split('-')
    section=re.search(r'<h2[^>]*id="s'+year+'(?:'+month+'|'+f'{int(month)-1:02}'+r')".*?</h2>(.*?)</table>',text,re.S|re.I)
    if not section:
        return []
    clean=lambda s:html.unescape(re.sub('<[^>]*>','',s)).strip()
    rows=[]
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>',re.sub(r'<!--.*?-->','',section[1],flags=re.S),re.S|re.I):
        cells=re.findall(r'<td\b[^>]*>(.*?)</td>',row,re.S|re.I)
        if len(cells)<3:continue
        match=re.search(r'(\d{4})/(\d{2}/\d{2})',clean(cells[0]))
        if not match:continue
        name=clean(cells[1].split('<br')[0])
        link=re.search(r'href="(https?://[^"]+)"',cells[1])
        if name:
            rows.append(dict(date=match[2],year=match[1],jp=name,title=name,season=season,official=html.unescape(link[1]) if link else ''))
    return rows

def title_key(name):
    return norm(re.sub(r'【第[1-9]クール】|[（(]※.*','',name))

def discover(now):
    season=quarter(now)
    cache=load('research/quarters.json',{})
    if season=='2026-10' or time.time()-cache.get(season,{}).get('checked',0)<20*3600:
        return
    suffix=['winter','spring','summer','autumn'][(now.month-1)//3]
    headers={'User-Agent':'AnimeStore/1.0 (personal anime schedule; Windows)'}
    for path in ['',f'archive/{now.year}_{suffix}.html']:
        response=requests.get('https://www.kansou.me/'+path,headers=headers,timeout=12)
        response.raise_for_status()
        rows=parse(response.content.decode('utf8'),season)
        if len(rows)>=10:break
    if len(rows)<10:raise ValueError('Incomplete Kansou table')
    titles={x.findtext('TID'):x.findtext('Title') for x in ET.parse(ROOT/'research/tv-titles.xml').iter('TitleItem')}
    delta=load('research/title-updates.json',{})
    params=dict(Command='TitleLookup',TID='*',Fields='TID,Title',LastUpdate=delta.get('since','20261226_000000-'))
    response=requests.get('https://cal.syoboi.jp/db.php',params=params,headers=headers,timeout=18)
    response.raise_for_status()
    doc=ET.fromstring(response.content)
    if doc.findtext('Result/Code') not in ('200','404'):raise ValueError('TitleLookup failed')
    changes=delta.get('titles',{})
    changes.update({x.findtext('TID'):x.findtext('Title') for x in doc.iter('TitleItem')})
    atomic(ROOT/'research/title-updates.json',dict(since=now.strftime('%Y%m%d_000000-'),titles=changes))
    titles.update(changes)
    names={}
    for tid,name in titles.items():
        if name:names.setdefault(title_key(name),[]).append(int(tid))
    old=cache.get(season,{}).get('rows',[])
    saved={title_key(x['jp']):x for x in old}
    for row in rows:
        key=title_key(row['jp'])
        if key in saved:continue
        matches=names.get(key,[])
        if len(matches)==1:row['tid']=matches[0]
        saved[key]=row
    for key,row in saved.items():
        if not row.get('tid') and len(names.get(key,[]))==1:row['tid']=names[key][0]
    cache[season]=dict(checked=int(time.time()),rows=list(saved.values()))
    atomic(ROOT/'research/quarters.json',cache)
    time.sleep(1.7)

def prepare(now):
    rules=load('config/collections.json')
    catalog=load('public/kaygez.json')
    by_tid={mapping[g['id']][0]:g for g in catalog if g['id'] in mapping}
    rows=[{**row,'season':'2026-10'} for row in load('public/fall.json')]
    for row in rows:
        if row['no']==31:row['title']='学生会也有洞！'
    for season,data in load('research/quarters.json',{}).items():
        if season>quarter(now):continue
        for row in data['rows']:
            key=season+'|'+row['jp']
            row.update(rules.get('matches',{}).get(key,{}))
            tid=row.get('tid')
            if tid in by_tid:continue
            if tid and tid in {v[0] for v in mapping.values()} and key not in mapping:continue
            if tid:mapping[key]=[tid,row['title'],row['jp']]
            row['tvKey']=key
            rows.append(row)
    return rows

def build(rows,now):
    rules=load('config/collections.json')
    catalog=load('public/kaygez.json')
    groups={g['id']:g for g in catalog}
    by_title={r['title']:r for r in rows}
    by_title.update({r['tvKey']:r for r in rows if 'tvKey' in r})
    automatic=set(rules['follow'])
    cutoff=as_time('2026-10-01 00:00').timestamp()
    for key,(tid,name,jp) in mapping.items():
        g=groups.get(key) or by_title.get(key)
        if not g or name in rules['exclude']+rules['cn']+rules['other'] or re.search(r'特别篇|特別編|短篇版|ショートアニメ|劇場版|先行放送',name):continue
        state=load(f'research/tv-schedule/{tid}.json',{'items':{}})
        first={num:t for num,t,ch in earliest(state)}
        recent=[v for v in first.values() if v>=cutoff]
        if not first or (g['season']<'2026-10' and len(recent)<2):continue
        if g.get('tvKey') and max(first.values())<as_time(g['season']+'-01 00:00').timestamp()-35*86400:continue
        if min(first.values())>now.timestamp() and quarter(datetime.fromtimestamp(min(first.values()),JST))>quarter(now):continue
        lengths=[r[3] for r in state['items'].values() if len(r)>3 and r[3] and first.get(r[0])==r[1]]
        if lengths and 1200<=statistics.median(lengths)<=2100:
            automatic.add(g['season']+'|'+g['title'])
    result=dict(rows=rows,automatic=sorted(automatic),cn=rules['cn'],other=rules['other'],
                displaySeasons=rules.get('displaySeasons',{}),quarter=quarter(now))
    atomic(ROOT/'research/tracking-feed.json',result)
    return result

