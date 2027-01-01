"""Japanese TV only, using Syoboi Calendar db.php. No requests in the browser."""
from datetime import datetime, timedelta, timezone
import json, os, tempfile, time, sys
from pathlib import Path
from xml.etree import ElementTree as ET
import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT/'research'/'tv-schedule'
OUTPUT = ROOT/'public'/'airings.json'
JST = timezone(timedelta(hours=9))
TV_GROUPS = {1,2,6,8,9,11,13,14,18,19,20,21,22,25,26,28}
REFRESH_HOURS = 12
FIELDS = 'TID,StTime,EdTime,Count,ChID,Flag,Deleted'
# Unnumbered TV specials in ProgLookup and two short tvk series absent from the feed.
# https://www.allcinema.net/cinema/404547
# https://afans.zone/ja/anime/638995 and Kansou 2026 summer (tvk)
FINALES = {
    'kf5f2acab84bf2c':(1,'2025-12-26 00:10','TBS'),
    'k216675491e1361':(1,'2026-03-31 00:00','TOKYO MX'),
    'k25ed8c1aea8613':(12,'2026-06-23 21:55','tvk'),
    'k2cbad22a3d4c2a':(12,'2026-09-22 21:55','tvk'),
}
mapping = json.loads((ROOT/'config'/'tv-map.json').read_text(encoding='utf8'))
_ch_file = ROOT/'research'/'tv-channels.xml'
channels = {int(x.findtext('ChID')):x.findtext('ChName') for x in
            ET.parse(_ch_file).iter('ChItem')
            if int(x.findtext('ChGID') or 0) in TV_GROUPS} if _ch_file.exists() else {}


def atomic(path, data):
    with tempfile.NamedTemporaryFile('w', encoding='utf8', dir=path.parent, delete=False) as temp:
        json.dump(data, temp, separators=(',',':'), ensure_ascii=False)
    try:
        os.replace(temp.name, path)
    finally:
        Path(temp.name).unlink(missing_ok=True)


def as_time(s):
    return datetime.fromisoformat(s).replace(tzinfo=JST)


def parse(raw):
    doc = ET.fromstring(raw)
    code = doc.findtext('Result/Code')
    if code not in ('200','404'):
        raise ValueError(f'Syoboi response {code}')
    return [{field.tag:field.text or '' for field in item} for item in doc.iter('ProgItem')]


def apply(states, ids, rows, now):
    touched = {tid:states.get(tid,{'items':{}}) for tid in ids}
    for row in rows:
        tid = int(row['TID'])
        if tid not in touched:
            continue
        items = touched[tid]['items']
        pid = row['PID']
        items.pop(pid, None)
        channel = int(row['ChID'] or 0)
        if channel not in channels or int(row['Deleted'] or 0) or int(row['Flag'] or 0)&8:
            continue
        if not row['Count'].isdigit() or int(row['Count'])<=0:
            continue
        start=as_time(row['StTime'])
        seconds=int((as_time(row['EdTime'])-start).total_seconds()) if row.get('EdTime') else 0
        items[pid] = [int(row['Count']), int(start.timestamp()),channel,seconds,int(row['Flag'] or 0)]
    for tid,state in touched.items():
        state['checked'] = now
        atomic(CACHE/f'{tid}.json',state)
        states[tid] = state


def earliest(state):
    first = {}
    for num,sec,ch,*duration in state['items'].values():
        if num not in first or sec<first[num][1]:
            first[num]=[num,sec,channels[ch]]
    return sorted(first.values(),key=lambda v:(v[1],v[0]))


def publish(states):
    output={}
    for key,(tid,_,_) in mapping.items():
        if tid in states:
            episodes=earliest(states[tid])
            if episodes:
                output[key]=episodes
    for key,(num,stamp,channel) in FINALES.items():
        output.setdefault(key,[[num,int(as_time(stamp).timestamp()),channel]])
    if output:
        atomic(OUTPUT,output)
    print(len(output),'TV listings,',sum(map(len,output.values())),'episodes',flush=True)


def update(offline=False,skip=()):
    CACHE.mkdir(exist_ok=True)
    ids = list(dict.fromkeys(entry[0] for entry in mapping.values()))
    states = {tid:json.loads((CACHE/f'{tid}.json').read_text(encoding='utf8'))
              for tid in ids if (CACHE/f'{tid}.json').exists()}
    now = int(time.time())
    if offline:
        return publish(states)
    cutoff=int(as_time('2026-09-01 00:00').timestamp())
    pending=[tid for tid in ids if tid not in skip and (tid not in states or any(
        row[1]>=cutoff and len(row)<5 for row in states[tid]['items'].values()))]
    recent=[tid for tid,st in states.items() if tid not in skip and now-st['checked']>=REFRESH_HOURS*3600
            and tid not in pending and (not st['items'] or any(row[1]>now-35*86400 for row in st['items'].values()))]
    last=0
    def refresh(group,since=None):
        nonlocal last
        params=dict(Command='ProgLookup', TID=','.join(map(str,group)), Fields=FIELDS)
        if since:
            params['LastUpdate']=datetime.fromtimestamp(since-900,JST).strftime('%Y%m%d_%H%M%S-')
        time.sleep(max(0,last+1.6-time.monotonic()))
        response=requests.get('https://cal.syoboi.jp/db.php',params=params,
            headers={'User-Agent':'AnimeStore/1.0 (personal anime schedule; Windows)'},timeout=(7,35))
        last=time.monotonic()
        response.raise_for_status()
        rows=parse(response.content)
        if len(rows)>=5000:
            if len(group)==1:
                raise ValueError('Schedule exceeds page size')
            mid=len(group)//2
            refresh(group[:mid],since)
            refresh(group[mid:],since)
            return
        apply(states,group,rows,now)
        print(len(states),'of',len(ids),'titles cached,',len(rows),'schedule rows',flush=True)
    try:
        for n in range(0,len(pending),20):
            refresh(pending[n:n+20])
        for n in range(0,len(recent),80):
            batch=recent[n:n+80]
            refresh(batch,min(states[tid]['checked'] for tid in batch))
    finally:
        publish(states)


if __name__=='__main__':
    update('--offline' in sys.argv)

