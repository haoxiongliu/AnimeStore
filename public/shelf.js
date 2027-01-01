// Join only the shelf presentation. The players and progress keep their original file IDs.
let online=[],gaps=[],tracking,seasonFilter='all',shelfTab='following',stateFilter='following',syncing=false
const trackKey=g=>g.season+'|'+(g.pair?.bili.title||g.title)
// Early releases retain their original progress and subscription keys.
const displaySeason=g=>tracking.displaySeasons?.[trackKey(g)]||g.season
const stateNames={following:'在追',paused:'搁置',dropped:'已弃番',done:'已看完'}
const stateOf=g=>tracking.decisions[trackKey(g)]||(tracking.automatic.includes(trackKey(g))?'following':'')
const category=g=>tracking.cn.includes(g.title)?'cn':tracking.other.includes(g.title)?'other':'new'
function unavailableShows(rows){
 const keys=new Set([...lib,...online].filter(g=>g.files.length).map(g=>g.season+'|'+titleKey(g.title)))
 const bvs=new Set(online.flatMap(g=>g.files.map(f=>f.bvid)))
 return rows.filter(row=>!row.links?.some(([,bv])=>bvs.has(bv))&&
  ![row.title,...row.title.split(' / '),row.jp].some(name=>keys.has(row.season+'|'+titleKey(name))))
  .map(row=>({title:row.title,alias:row.jp,season:row.season,files:[],gap:row,date:0}))
}
function prepareUpdates(groups){
 for(const g of groups){
  const latest=Math.max(...g.files.map(f=>f.num??0))
  const times=g.files.filter(f=>(f.num??0)===latest).map(f=>{
   const id=(f.online?trackKey(g):'local|'+g.title)+'|'+(f.num??'main')
   return tracking.first[id]||[f.date||g.date,'文件记录估算']
  }).sort((a,b)=>a[0]-b[0])
  g.latest=latest
  g.updated=times[0]?.[0]||0
  g.updateLabel=times.length?(latest?'第 '+latest+' 话':'正片')+' · '+times[0][1]+' · '+new Date(g.updated).toLocaleString('zh-CN'):''
 }
}
function byUpdate(a,b){
 return b.updated-a.updated||a.title.localeCompare(b.title,'zh-CN')
}
function trackActions(g,summary,compact=summary){
 const state=stateOf(g)
 const actions=state==='following'?['done','paused','dropped']:state==='paused'?['following','done','dropped']:['following']
 return `<div class="card-meta"><small title="${esc(summary)}"><span>${esc(summary)}</span>${compact!==summary?`<span class="compact-progress">${esc(compact)}</span>`:''}</small><div class="track-actions" data-key="${esc(trackKey(g))}">${g.gap?'':heart(g)}${actions.map(k=>{
  const label=k==='following'?(state?'恢复追番':'加入追番'):stateNames[k]
  return `<button data-status="${k}" title="${label}" aria-label="${label} · ${esc(g.title)}">${icon(k)}</button>`
 }).join('')}</div></div>`
}
async function post(url,data){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 if(!response.ok)throw Error()
 return response.json()
}
async function syncShows(){
 if(syncing)return
 syncing=true
 const button=$('#sync')
 button.disabled=true;button.querySelector('span').textContent='更新中…'
 try{
  const report=await post('/sync',{})
  if(!await scan('links'))return
  const audit=report.audit
  const summary=report.added?'新增 '+report.added+' 话':'暂无新增片源'
  const checked=audit?.checked?' · 复查 '+audit.checked+' 条旧链接':''
  const flagged=audit?.flagged?.length?' · '+audit.flagged.length+' 条疑似失效':''
  const uncertain=audit?.uncertain?' · '+audit.uncertain+' 条未确认':''
  msg(report.errors.length?report.errors.join('、')+' 更新失败，保留原记录':report.cached?'刚刚已检查过更新':summary+checked+flagged+uncertain)
 }catch{msg('更新失败，已保留原片源')}
 finally{syncing=false;const el=$('#sync');if(el){el.disabled=false;el.querySelector('span').textContent='更新追番'}}
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-status]')
 if(!button)return
 const id=button.parentElement.dataset.key,status=button.dataset.status
 const g=shelfGroups().find(g=>trackKey(g)===id),f=g&&last(g),p=f&&recent[f.id]
 const progress=p?{file:f.id,num:f.num,pos:p.pos||0,dur:p.dur||0,at:p.at||0}:null
 button.disabled=true
 try{
  tracking.decisions=await post('/tracking',{id,status,progress})
  if(status!=='following'){
   tracking.archived??={}
   tracking.archived[id]={status,progress,at:Date.now()}
  }
  localStorage.setItem('yf.followChange',Date.now())
  redrawShelf()
  msg((status==='following'?'已加入追番':stateNames[status]+'，已存档')+' · '+id.slice(id.indexOf('|')+1))
 }catch{button.disabled=false;msg('保存失败，请重试')}
})
window.addEventListener('storage',e=>{if(e.key==='yf.followChange')scan('links')})
async function checkRefresh(){
 if(document.hidden||!tracking||syncing||$('.screen'))return
 try{
  const report=await get('/refresh-status')
  if(report?.at> (tracking.report?.at||0))await scan('links')
 }catch{}
}
document.addEventListener('visibilitychange',checkRefresh)
setInterval(checkRefresh,300000)
let serverProgress={}
const lastProgressSync=new Map()
const progressShowKey=g=>trackKey((g.pair||pairs.get(g.id))?.bili||g)
function progressEpKey(g,f){
 if(Number.isInteger(f.num))return isSplit(f)?f.num+':'+f.label:String(f.num)
 if(isSpecial(f)){
  const m=(f.label||'').match(/第\s*(\d+)\s*话/)
  return m?'sp:'+m[1]:'sp'
 }
 return f.online&&g.files.length>1&&Number.isInteger(f.p)?'p'+f.p:'main'
}
function formatSavedProgress(entry,epKey=''){
 if(!entry)return ''
 const epLabel=String(epKey).startsWith('sp')?(entry.num!=null?'先行 · 第 '+entry.num+' 话':'先行'):entry.num!=null?'第 '+entry.num+' 话':'正片'
 if(entry.done||(entry.dur>0&&entry.pos/entry.dur*100>97))return epLabel+' · 已看完'
 if(entry.dur>0&&entry.pos>0)return epLabel+' · 看到 '+time(entry.pos)
 return '上次打开 · '+epLabel
}
function savedShowProgress(g){
 const sp=serverProgress[progressShowKey(g)]
 if(sp?.last&&sp.episodes?.[sp.last])return [sp.episodes[sp.last],sp.last]
 const arch=tracking.archived?.[trackKey(g)]?.progress
 return arch?[arch,'']:[null,'']
}
function syncEpisodeProgress(group,file,entry,flush=false){
 const g=group||[...lib,...online].find(x=>x.files.some(f=>f.id===file.id))
 if(!g)return
 const show=progressShowKey(g),ep=progressEpKey(g,file)
 const key=show+'|'+ep
 const payload={
  show,ep,num:Number.isInteger(file.num)?file.num:(isSpecial(file)&&/第\s*(\d+)\s*话/.test(file.label||'')?Number(file.label.match(/第\s*(\d+)\s*话/)[1]):null),
  pos:Number.isFinite(entry.pos)?entry.pos:0,
  dur:Number.isFinite(entry.dur)?entry.dur:0,
  at:entry.at||Date.now(),
  opened:Boolean(entry.opened),
  source:file.online?'bili':'local',
  ref:file.online?(file.bvid+':'+file.p):file.name
 }
 const bucket=serverProgress[show]??={episodes:{},last:null,updatedAt:0}
 const prev=bucket.episodes[ep]
 const gotDuration=!prev?.dur&&payload.dur>0
 const mergedPos=payload.dur>0?payload.pos:(prev?.pos||0)
 const mergedDur=payload.dur>0?payload.dur:(prev?.dur||0)
 bucket.episodes[ep]={...payload,pos:mergedPos,dur:mergedDur,done:Boolean(mergedDur>0&&mergedPos/mergedDur*100>97)}
 if(payload.at>=(bucket.updatedAt||0)){bucket.last=ep;bucket.updatedAt=payload.at}
 const now=Date.now(),lastAt=lastProgressSync.get(key)||0
 if(!flush&&!gotDuration&&now-lastAt<5000)return
 lastProgressSync.set(key,now)
 fetch('/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),keepalive:flush}).catch(()=>{})
}
function syncAllProgress(remote){
 serverProgress=remote&&typeof remote==='object'?remote:{}
 recent=read('progress',{})
 let localDirty=false
 const backfill=new Map()
 for(const g of [...lib,...online]){
  const show=progressShowKey(g)
  for(const f of g.files){
   const ep=progressEpKey(g,f)
   const srv=serverProgress[show]?.episodes?.[ep]
   const loc=recent[f.id]
   if(srv&&(!loc||srv.at>(loc.at||0)||(!(loc.dur>0)&&srv.dur>0))){
    const at=Math.max(srv.at||0,loc?.at||0)
    const pos=srv.dur>0?srv.pos:(loc?.pos||0)
    const dur=srv.dur>0?srv.dur:(loc?.dur||0)
    recent[f.id]={pos,dur,at,...(srv.opened||loc?.opened?{opened:true}:{})}
    localDirty=true
   }else if(loc&&(!srv||(loc.at||0)>srv.at||(!(srv.dur>0)&&loc.dur>0))){
    const k=show+'|'+ep
    const cand={
     show,ep,num:Number.isInteger(f.num)?f.num:null,
     pos:Number.isFinite(loc.pos)?loc.pos:0,
     dur:Number.isFinite(loc.dur)?loc.dur:0,
     at:loc.at||Date.now(),
     opened:Boolean(loc.opened),
     source:f.online?'bili':'local',
     ref:f.online?(f.bvid+':'+f.p):f.name
    }
    const cur=backfill.get(k)
    if(!cur||cand.at>cur.at||(!(cur.dur>0)&&cand.dur>0))backfill.set(k,cand)
   }
  }
 }
 if(localDirty)save('progress',recent)
 if(backfill.size){
  const entries=[...backfill.values()]
  for(const item of entries){
   const b=serverProgress[item.show]??={episodes:{},last:null,updatedAt:0}
   b.episodes[item.ep]={...item,done:Boolean(item.dur>0&&item.pos/item.dur*100>97)}
   if(item.at>=(b.updatedAt||0)){b.last=item.ep;b.updatedAt=item.at}
  }
  fetch('/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({entries})}).catch(()=>{})
 }
}
function gapCard(g){
 const row=g.gap
 const [saved,savedKey]=savedShowProgress(g)
 if(g.orphan){
  const detail=formatSavedProgress(saved,savedKey)||'暂无片源'
  return `<article class="gap-card"><div class="cover">${icon('folder')}<span>${stateOf(g)==='following'?'待补片源':'已存档'}</span></div><div class="caption"><h3>${esc(g.title)}</h3></div>${trackActions(g,detail)}</article>`
 }
 const future=Date.now()<Date.parse((row.year||g.season.slice(0,4))+'-'+row.date.replace('/','-')+'T00:00:00+09:00')
 const status=future?'尚未开播':'暂无片源'
 const sid=tracking.bangumi?.[trackKey(g)]
 const subject=Number.isInteger(sid)?sid:null
 const link=subject?'https://bgm.tv/subject/'+subject:/^https?:\/\//.test(row.official||'')?row.official:'https://www.kansou.me/'
 const hint=[row.title,row.jp,subject?'查看 Bangumi 条目 ↗':row.official?'查看官网 ↗':'查看新番表 ↗'].filter(Boolean).join('\n')
 const meta=formatSavedProgress(saved,savedKey)||(row.date+' 开播')
 return `<article class="gap-card" data-origin="missing"><a href="${esc(link)}" target="_blank" rel="noopener noreferrer" title="${esc(hint)}">
 <div class="cover gap-kv" ${subject?`data-kv="${subject}"`:''}>${subject?kvContent(tracking.cards?.[subject]):'<div class="kv-art">'+icon('folder')+'</div>'}<span class="missing-tag">${status}</span></div>
 <div class="caption"><h3>${esc(g.title)}</h3></div></a>${trackActions(g,meta)}</article>`
}
function kvContent(data){
 const image=data?.image?.startsWith('https://lain.bgm.tv/')?`<img src="${esc(data.image)}" loading="lazy" referrerpolicy="no-referrer" alt="">`:''
 return `<div class="kv-art">${image}</div>`
}
const COVER_TTL=7*24*3600*1000
const hasFreshCover=c=>Boolean(c&&(c.image?Date.now()-(c.at||0)<COVER_TTL:Date.now()-(c.at||0)<900000))
const kvQueue=new Map()
let kvActive=0
async function drainKV(){
 while(kvQueue.size){
  const [id,cover]=kvQueue.entries().next().value
  kvQueue.delete(id)
  if(!cover.isConnected||hasFreshCover(tracking.cards?.[id]))continue
  try{
   const data=await get('/rating/'+id+'?card=1')
   if(!data.unavailable){
    tracking.cards??={}
    tracking.cards[id]=data
    for(const el of document.querySelectorAll(`[data-kv="${id}"] .kv-art`))el.outerHTML=kvContent(data)
   }
  }catch{}
  if(kvQueue.size)await new Promise(resolve=>setTimeout(resolve,120))
 }
}
function updateKV(){
 while(kvActive<4&&kvQueue.size){
  kvActive++
  drainKV().finally(()=>{kvActive--;if(kvQueue.size)updateKV()})
 }
}
const kvObserver=new IntersectionObserver(entries=>{
 for(const entry of entries){
  const el=entry.target
  if(entry.isIntersecting)kvQueue.set(el.dataset.kv,el)
  else if(kvQueue.get(el.dataset.kv)===el)kvQueue.delete(el.dataset.kv)
 }
 updateKV()
},{rootMargin:'250px'})
function observeKV(){
 kvObserver.disconnect()
 kvQueue.clear()
 for(const el of document.querySelectorAll('[data-kv]')){
  if(!hasFreshCover(tracking.cards?.[el.dataset.kv]))kvObserver.observe(el)
 }
}
const pairs=new Map()
const titleKey=s=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
function pairSources(){
 pairs.clear()
 const buckets=new Map()
 for(const g of [...lib,...online]){
  const key=g.season+'|'+titleKey(g.title)
  if(!buckets.has(key))buckets.set(key,[])
  buckets.get(key).push(g)
 }
 for(const entries of buckets.values()){
  if(entries.length!==2||entries[0].online||!entries[1].online)continue
  const [local,bili]=entries
  const files=[...local.files,...bili.files].sort((a,b)=>(a.num??Infinity)-(b.num??Infinity))
  const pair={local,bili,files}
  pairs.set(local.id,pair)
  pairs.set(bili.id,pair)
 }
}
function shelfGroups(){
 const result=[]
 for(const g of lib){
  const pair=pairs.get(g.id)
  if(!pair){
   result.push(g)
   continue
  }
  result.push({...g,pair,alias:pair.bili.title+' '+pair.bili.alias,
   date:Math.max(g.date,pair.bili.date),files:pair.files})
 }
 result.push(...online.filter(g=>!pairs.has(g.id)))
 return result
}
function favoriteIds(id){
 const pair=pairs.get(id)
 return pair?[pair.local.id,pair.bili.id]:[id]
}
const isFavorite=id=>favoriteIds(id).some(key=>stars.has(key))
function episodeCount(g){
 const regular=g.files.filter(x=>!isSpecial(x))
 if(!regular.length)return g.files.length
 if(!g.pair&&!regular.some(isSplit))return regular.length
 const numbered=new Set(regular.map(f=>f.num).filter(n=>n!=null))
 return numbered.size||1
}
const localSeason={
 '学生会也有洞！':'2026-10','幼女战记 Ⅱ':'2026-07','大小姐才不会玩格斗游戏':'2026-07',
 '手握多张王牌的维多利亚':'2026-07','缎带英雄':'2026-07','烟瘾猫':'2026-07',
 'GROW UP SHOW ～向日葵马戏团～':'2026-07','BanG Dream！梦想妄想世界':'2026-07',
 '上伊那牡丹，醉姿如百合':'2026-04','超时空辉夜姬！':'2026-01','名侦探光之美少女！':'2026-01'
}
const seasonLabels={'2026-10':'2026 秋季','2026-07':'2026 夏季','2026-04':'2026 春季','2026-01':'2026 冬季','2025-10':'2025 秋季','2025-07':'2025 夏季','2025-04':'2025 春季','2025-01':'2025 冬季',earlier:'更早的番剧',special:'其他与先行放送',unknown:'季度待定'}
for(const year of [2024,2023,2022,2019,2018]){
 for(const [month,name] of [['10','秋'],['07','夏'],['04','春'],['01','冬']]){
  seasonLabels[year+'-'+month]=year+' '+name+'季'
 }
}
const orderedSeasons=()=>Object.entries(seasonLabels).sort(([a],[b])=>/^\d/.test(a)&&/^\d/.test(b)?b.localeCompare(a):/^\d/.test(a)?-1:/^\d/.test(b)?1:0)
function classify(g){
 if(localSeason[g.title])return localSeason[g.title]
 const match=online.find(o=>titleKey(o.title)===titleKey(g.title))
 return match?.season||tracking.rows.find(r=>titleKey(r.title)===titleKey(g.title))?.season||'unknown'
}
function streaming(data){
 return data.map(g=>{
  const files=g.parts.map(([bvid,p,cid,num,label])=>({
   id:g.playbackIds?.[bvid+':'+p]||g.id+'-'+bvid+'-'+p,online:true,bvid,p,cid,num,label,group:g.authors?.[bvid]||'KAYGEZ',name:g.title,rel:[g.title,g.alias,bvid,g.authors?.[bvid]||'KAYGEZ','B站'].join(' ')
  }))
  return {...g,online:true,files}
 })
}
function seasonGrid(groups){
 const grouped=new Map()
 for(const g of groups){
  const season=displaySeason(g)
  if(!grouped.has(season))grouped.set(season,[])
  grouped.get(season).push(g)
 }
 return orderedSeasons().filter(([code])=>grouped.has(code)).map(([code,label])=>{
  const cards=grouped.get(code)
  const missing=cards.filter(g=>g.gap).length
  return `<section class="season" data-season="${code}"><h2>${label}<em>${cards.length}</em>${missing?`<small>${missing} 部暂无片源</small>`:''}</h2><div class="collection ${layout}">${cards.map(card).join('')}</div></section>`
 }).join('')
}
function quarterIndex(season){
 const match=/^(\d{4})-(01|04|07|10)$/.exec(season)
 return match?Number(match[1])*4+(Number(match[2])-1)/3:NaN
}
function followingGrid(groups,now=new Date()){
 const current=now.getFullYear()*4+Math.floor(now.getMonth()/3)
 const sections=[0,1,2].map(age=>{
  const index=current-age
  return {key:'q'+age,label:Math.floor(index/4)+'冬春夏秋'[index%4],items:[]}
 })
 sections.push({key:'older',label:'更早',items:[]})
 for(const g of groups){
  const age=current-quarterIndex(displaySeason(g))
  sections[age>=0&&age<3?age:3].items.push(g)
 }
 return sections.filter(section=>section.items.length).map(({key,label,items})=>
  `<section class="season follow-band" data-band="${key}"><h2>${label}<em>${items.length}</em></h2><div class="collection ${layout}">${items.map(card).join('')}</div></section>`
 ).join('')
}
function library(page,keepHero=false){
 const stage=$('#playback')
 if(!stage)lastPage=location.hash.slice(1)||'home'
 const term=q.value.trim().toLowerCase(), home=page==='home'
 if(page==='folders'&&!term){main.innerHTML=folders(lib);return}
 const all=shelfGroups()
 if(home){
  all.push(...gaps)
  // Keep archived entries discoverable even if a local folder or seasonal index disappears.
  const known=new Set(all.map(trackKey))
  for(const [id,state] of Object.entries(tracking.decisions)){
   if(known.has(id)||!id.includes('|'))continue
   const split=id.indexOf('|'),season=id.slice(0,split),title=id.slice(split+1)
   all.push({title,season,files:[],gap:{title},orphan:true,date:0})
  }
 }
 prepareUpdates(all)
 const trackingView=home&&!term&&shelfTab==='following'
 const seasons=home&&!term&&shelfTab==='new'
 const visible=all.filter(g=>!g.gap||g.season===tracking.quarter||!!stateOf(g))
 let groups=home?visible:all
 if(page==='likes')groups=groups.filter(g=>isFavorite(g.id))
 if(page==='history')groups=groups.filter(last).sort((a,b)=>recent[last(b).id].at-recent[last(a).id].at)
 if(term)groups=groups.filter(g=>(g.title+' '+(g.alias||'')).toLowerCase().includes(term)||g.files.some(f=>f.rel.toLowerCase().includes(term)))
 else if(trackingView)groups=all.filter(g=>stateOf(g)===stateFilter)
 else if(home)groups=visible.filter(g=>!g.orphan&&category(g)===shelfTab&&(!seasons||seasonFilter==='all'||seasonFilter===displaySeason(g)))
 if(trackingView&&stateFilter!=='following')groups.sort((a,b)=>(tracking.archived?.[trackKey(b)]?.at||0)-(tracking.archived?.[trackKey(a)]?.at||0)||byUpdate(a,b))
 else if(trackingView)groups.sort(byUpdate)
 else if(page!=='history'){
  if(sort==='name')groups.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'))
  else if(sort==='count')groups.sort((a,b)=>episodeCount(b)-episodeCount(a))
  else groups.sort(byUpdate)
 }
 // The carousel belongs to the library, independent of the selected shelf.
 const banner=stage||home&&!term&&keepHero&&$('#hero')
 const banners=home&&!term&&!banner?all.filter(g=>!g.gap&&(stateOf(g)==='following'||(!stateOf(g)&&last(g)))):[]
 const show=banners.length>0
 const filterBar=`<div class="sources">${[['following','追番中'],['new','新番'],['cn','国动'],['other','其他动画']].map(([k,label])=>`<button data-shelf="${k}" aria-pressed="${shelfTab===k}">${label}</button>`).join('')}</div>`
 const choices=orderedSeasons().filter(([k])=>visible.some(g=>displaySeason(g)===k&&category(g)==='new'))
 const report=tracking.report
 const checked=report?'上次检查 '+new Date(report.at).toLocaleString('zh-CN')+(report.errors.length?' · '+report.errors.join('、')+'失败':''):'检查在追作品的片源'
 const tracker=`<select id="track-state" aria-label="追番状态">${Object.entries(stateNames).map(([k,label])=>`<option value="${k}" ${stateFilter===k?'selected':''}>${label} · ${all.filter(g=>stateOf(g)===k).length}</option>`).join('')}</select>
 ${stateFilter==='following'?`<button id="sync" title="${esc(checked)}" ${syncing?'disabled':''}>${icon('refresh')}<span>${syncing?'更新中…':'更新追番'}</span></button>`:''}`
 const shelf=`<div class="toolbar">
 ${home&&!term?filterBar:`<h2>${term?'搜索结果':sections[page]} <em>${groups.length}</em></h2>`}
 <div class="tools">${trackingView?tracker:''}${seasons?`<select id="season" aria-label="选择季度"><option value="all">全部季度</option>${choices.map(([k,label])=>`<option value="${k}">${label}</option>`).join('')}</select>`:''}
 ${page==='history'||trackingView?'':`<label class="sort" title="按最新话首次有片源的时间倒序排列">${icon('sort')}<select id="sort" aria-label="排序"><option value="updates">最新更新</option><option value="name">按名称</option><option value="count">按数量</option></select>${icon('down')}</label>`}
 <div class="switch">${['grid','list'].map(k=>`<button class="icon ${layout===k?'active':''}" data-view="${k}" aria-label="${k==='grid'?'网格':'列表'}">${icon(k)}</button>`).join('')}</div></div></div>
 ${seasons?seasonGrid(groups):trackingView&&stateFilter==='following'?followingGrid(groups):`<div class="collection ${layout}">${groups.map(card).join('')}</div>`}
 ${!groups.length?`<div class="empty">${term?'没有找到相关视频':page==='likes'?'点击爱心收藏喜欢的番剧':page==='history'?'播放或打开过的番剧会显示在这里':trackingView&&stateFilter==='following'?'从新番、国动或其他动画中加入追番':'这里还没有番剧'}</div>`:''}
 <footer>${groups.length} 部${trackingView?(stateFilter==='following'?' · 按最新话首次有片源的时间排序':' · 已存档，暂停更新'):''}</footer>`
 if(banner){
  while(banner.nextSibling)banner.nextSibling.remove()
  banner.insertAdjacentHTML('afterend',shelf)
 }else main.innerHTML=(show?'<section id="hero"></section>':'')+shelf
 observeKV()
 if(show){
  slides=banners.sort((a,b)=>(recent[last(b)?.id]?.at||0)-(recent[last(a)?.id]?.at||0)||byUpdate(a,b)).slice(0,5)
  carousel%=slides.length;hero()
 }
 if($('#sort')){$('#sort').value=['name','count'].includes(sort)?sort:'updates';$('#sort').onchange=e=>{sort=e.target.value;save('shelfSort',sort);library(page,true)}}
 if($('#season')){$('#season').value=seasonFilter;$('#season').onchange=e=>{seasonFilter=e.target.value;library(page,true)}}
 if($('#track-state'))$('#track-state').onchange=e=>{stateFilter=e.target.value;library(page,true)}
 if($('#sync'))$('#sync').onclick=syncShows
 document.querySelectorAll('[data-shelf]').forEach(el=>el.onclick=()=>{shelfTab=el.dataset.shelf;stateFilter='following';library(page,true)})
}
function card(g){
 if(g.gap)return gapCard(g)
 const f=playFile(g), p=recent[f.id], on=g.online
 const groups=[...new Set(g.files.map(x=>x.group).filter(Boolean))]
 const complete=tracking.completed?.[trackKey(g)]
 const regular=g.files.filter(x=>!isSpecial(x)), specials=g.files.filter(isSpecial)
 const numbers=regular.filter(x=>x.num!=null).map(x=>x.num)
 const start=Math.min(...numbers)
 const range=g.authors&&start>1&&g.latest-start+1===new Set(numbers).size
 const baseLabel=!regular.length&&specials.length?(specials.length===1?(specials[0].label||'特殊话'):specials.length+' 个特殊话'):range?(start===g.latest?'仅第 '+start+' 话':'第 '+start+'–'+g.latest+' 话'):complete?'全 '+complete.count+' 话':g.latest>0&&episodeCount(g)!==g.latest?'更新至第 '+g.latest+' 话':g.pair?(episodeCount(g)===1?shortEp(f):episodeCount(g)+' 话'):on?(regular.length===1?(regular[0].num==null?'正片':ep(regular[0])):regular.some(x=>x.num===null)?regular.length+' 个分段':regular.length+' 话'):count(g)
 const label=regular.length&&specials.length?baseLabel+' · 含特殊话':baseLabel
 const origins=g.pair?['本地','B 站']:[on?'B 站':'本地']
 const summary=p?.dur>0?shortEp(f)+' · '+(ratio(f)>97?'已看完':'看到 '+time(p.pos)):
  on||g.pair?(p?'上次打开 · '+shortEp(f):'尚未观看'):groups.join(' / ')||'本地视频'
 const compact=p?.dur>0?shortEp(f)+' · '+(ratio(f)>97?'看完':time(p.pos)):p?shortEp(f):summary
 return `<article data-origin="${g.pair?'both':on?'bili':'local'}"><a href="${watch(f)}" title="${esc([g.title+' · '+origins.join(' / '),complete?'电视播毕，正片已收齐，暂停更新':'',g.updateLabel].filter(Boolean).join('\n'))}">
 <div class="cover"><span class="postername">${esc(g.title)}</span><img src="${esc(g.cover+(on&&g.cover.includes('hdslb.com/')?'@480w_270h_1c.webp':''))}" referrerpolicy="no-referrer" loading="lazy" alt=""><span class="origins">${origins.map(s=>`<span class="origin${s==='B 站'?' bili':''}">${s}</span>`).join('')}</span><span class="badge">${label}</span><div class="hoverplay">${icon('play')}</div>${p?.dur>0?`<div class="progress" style="width:${ratio(f)}%"></div>`:''}</div>
 <div class="caption"><h3>${esc(g.title)}</h3></div></a>${trackActions(g,summary,compact)}</article>`
}
function isSplit(f){return f.online&&['上','下'].includes(f.label)}
function isSpecial(f){return f.online&&f.num===null&&/^(?:先行|特别篇|SP|OVA)(?:\s*·|$)/.test(f.label||'')}
function shortEp(f){return isSplit(f)?ep(f)+'（'+f.label+'）':isSpecial(f)?f.label.split(' · ')[0]:f.num==null?(/^(P\d+|第 \d+ 话) · /.test(f.label||'')?f.label.split(' · ')[0]:'正片'):ep(f)}
function biliDate(at,full=false){
 const date=new Date(at),pad=n=>String(n).padStart(2,'0')
 const day=(full||date.getFullYear()!==new Date().getFullYear()?date.getFullYear()+'/':'')+pad(date.getMonth()+1)+'/'+pad(date.getDate())
 return day+' '+pad(date.getHours())+':'+pad(date.getMinutes())
}
function episodeTime(g,x){
 const info=tracking.published?.[x.bvid]
 const id=trackKey(g)+'|'+x.num
 const single=tracking.singles?.[id]
 if(info?.[1]===1)return {at:info[0],title:'B 站投稿时间'}
 if(single)return {at:single[0],title:'同一话的 B 站单集投稿 · '+single[1]}
 const seen=tracking.first[id]
 if(seen?.[1]==='首次检测到新分 P'&&!isSplit(x))return {at:seen[0],title:'AnimeStore 首次发现此分 P',detected:true}
 return null
}
function biliUpdate(g){
 const source=g.online?g:pairs.get(g.id)?.bili
 if(!source)return ''
 const latest=source.files.reduce((a,b)=>(b.num??0)>=(a.num??0)?b:a)
 const stamp=episodeTime(source,latest)
 const at=stamp?.at||tracking.published?.[latest.bvid]?.[0]
 if(!at)return ''
 const label=!stamp?'B 站多 P 投稿':stamp.detected?'首次发现'+shortEp(latest):'B 站更新'+(latest.num?'至'+shortEp(latest):'')
 const title=stamp?.title||'整条投稿的发布时间，最新分 P 时间未知'
 return `<small class="bili-update" title="${esc(title)}">${label} · <time datetime="${new Date(at).toISOString()}">${biliDate(at,true)}</time></small>`
}
function bvHealthState(bvid,p){
 const health=tracking.health
 if(!health)return ''
 const direct=health[bvid+':'+p]?.state
 if(direct)return direct
 for(const [ref,entry] of Object.entries(health)){
  if(ref.startsWith(bvid+':')&&entry.hd==='missing'&&(entry.state==='suspect'||entry.state==='unavailable'))return entry.state
 }
 return ''
}
function episodeStamp(g,x){
 if(!x.online)return ''
 const state=bvHealthState(x.bvid,x.p)
 if(state==='suspect'||state==='unavailable')return '<small class="ep-date" style="color:#bd5266">'+(state==='suspect'?'疑似失效':'链接失效')+'</small>'
 const stamp=episodeTime(g,x)
 if(!stamp){
  const post=tracking.published?.[x.bvid]
  if(post?.[1]>1&&x.p===1)return `<time class="ep-date" title="整条投稿的发布时间，非单独分 P 时间" datetime="${new Date(post[0]).toISOString()}">投稿 ${biliDate(post[0])}</time>`
  return ''
 }
 const title=stamp.title+' · '+biliDate(stamp.at,true)
 return `<time class="ep-date" datetime="${new Date(stamp.at).toISOString()}" title="${esc(title)}">${stamp.detected?'发现 ':''}${biliDate(stamp.at)}</time>`
}
function bangumiLink(g,f){
 const map=tracking.bangumi||{}
 const subject=map[trackKey(g)]||map[trackKey(pairs.get(g.id)?.bili||g)]
 const sid=Array.isArray(subject)?subject[f.p-1]:subject
 const link=document.createElement('a')
 link.className='bangumi-link'
 link.target='_blank'
 link.rel='noopener noreferrer'
 link.innerHTML='<span>Bangumi</span><strong>↗</strong>'
 if(Number.isInteger(sid)){
  link.href='https://bgm.tv/subject/'+sid
  link.dataset.subject=sid
  link.title='打开 Bangumi 条目'
 }else{
  link.href='https://bgm.tv/subject_search/'+encodeURIComponent(g.title)+'?cat=2'
  link.querySelector('strong').textContent='搜索 ↗'
  link.title='在 Bangumi 搜索条目'
 }
 $('.watchtitle>span').after(link)
}
function refreshVisibleRating(){
 if(!document.hidden&&$('.gap-kv'))observeKV()
}
setInterval(refreshVisibleRating,300000)
document.addEventListener('visibilitychange',refreshVisibleRating)
function episodePanel(g,f){
 bangumiLink(g,f)
 const pair=pairs.get(g.id), aside=main.querySelector('.theater aside')
 function show(source){
  const active=source.id===g.id
  const label=source.online?'B 站':'本地'
  const amount=source.files.length
  const unit=source.online?(source.files.every(x=>x.num!=null&&!isSplit(x))?'话':source.files.some(isSpecial)?'集':'段'):'个文件'
  const tabs=pair?`<div class="episode-tabs" role="group" aria-label="播放来源">${[['local','本地'],['bili','B 站']].map(([key,name])=>
   `<button type="button" data-player="${key}" aria-pressed="${pair[key].id===source.id}">${name}</button>`).join('')}</div>`:''
  const notice=active?(source.files.some(isSplit)?`<p class="source-note">${source.files[0].num>1?'目前从第 '+source.files[0].num+' 话开始收录。':''}上下两段请按顺序观看。</p>`:''):`<p class="source-note">${label}暂无${shortEp(f)}，当前播放不变。</p>`
  const parts=new Map()
  if(source.online)for(const file of source.files)parts.set(file.bvid,(parts.get(file.bvid)||0)+1)
  const entries=source.files.map(x=>{
   const detail=isSplit(x)?'':isSpecial(x)?(x.label.includes(' · ')?x.label.split(' · ').slice(1).join(' · '):'特殊话'):x.online?(x.label?.replace(/^第 [0-9]+ 话 · /,'')||(parts.get(x.bvid)>1?'P'+x.p:'')):x.group||x.name
   const title=x.online?x.label||ep(x):x.name
   return `<a href="${watch(x)}" title="${esc(title)}" class="${x.id===f.id?'current':''}"><strong>${shortEp(x)}</strong><small>${esc(detail)}</small>${episodeStamp(source,x)}${x.id===f.id?icon('play'):ratio(x)>97?'✓':''}</a>`
  })
  aside.innerHTML=`<div class="episode-heading"><h3>选集 <em>${amount} ${unit}</em></h3>${tabs}</div>${notice}<div class="eps">${entries.join('')}</div>`
  for(const button of aside.querySelectorAll('[data-player]')){
   button.onclick=()=>{
    const target=pair[button.dataset.player]
    if(target.id===source.id)return
    if(target.id===g.id)return show(g)
    const matching=target.files.filter(x=>x.num===f.num)
    const same=last({files:matching})||matching[0]
    if(same)location.hash=watch(same)
    else show(target)
   }
  }
  const panel=aside.querySelector('.eps'),current=panel.querySelector('.current')
  if(current)panel.scrollTop=Math.max(0,current.offsetTop-panel.offsetTop-panel.clientHeight/2)
 }
 show(g)
}
const postModes=new Map()
function biliPlayer(g,f){
 const index=g.files.indexOf(f),next=g.files[index+1]
 const ref=f.bvid+':'+f.p
 const preferBasic=g.basic?.includes(f.bvid)||tracking.health?.[ref]?.state==='basic'
 const hd=preferBasic?(postModes.get(ref)??false):read('cinema',true)
 const url=new URL('https://player.bilibili.com/player.html')
 url.search=new URLSearchParams({bvid:f.bvid,p:f.p,...(f.cid?{cid:f.cid}:{}),danmaku:1,autoplay:1})
 const start=recent[f.id]?.dur&&ratio(f)<=97?Math.floor(recent[f.id].pos):0
 if(start>0)url.searchParams.set('t',start)
 const originUrl=new URL(bv(f.bvid+'/'))
 if(f.p!==1||!g.authors?.[f.bvid])originUrl.searchParams.set('p',f.p)
 if(start>0)originUrl.searchParams.set('t',start)
 const origin=originUrl.href
 const col=g.sid?'https://space.bilibili.com/690151424/lists/'+g.sid+'?type=season':null
 recordProgress(f,{...recent[f.id],opened:true},g,true)
 $('#playback').innerHTML=`<div class="watchtitle"><a class="icon" href="#${lastPage}" title="收起播放器">${icon('back')}</a><h2>${esc(g.title)}</h2><span>${isSpecial(f)?esc(f.label):shortEp(f)}</span>${biliUpdate(g)}${heart(g)}</div>
 <div class="theater"><section><div class="screen"><div class="stage"><iframe class="${hd?'cinema':''}" scrolling="no" src="${esc(hd?origin:url.href)}" title="${esc(g.title)} · ${shortEp(f)}" sandbox="allow-scripts allow-same-origin allow-presentation" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div>
 <div class="controls online"><strong title="${esc(f.group)}">${esc(f.group)}</strong><div class="cinema-modes" role="group" aria-label="播放模式"><button data-cinema="hd" aria-pressed="${hd}">站内高清</button><button data-cinema="basic" aria-pressed="${!hd}">普通</button></div>${out(origin,'B 站原页 ↗','open-hd')}${col?out(col,'完整合集 ↗'):''}
 ${next?`<a class="next" href="${watch(next)}">${next.num===null||isSplit(next)&&f.num===next.num?'下一段':next.num===f.num+1?'下一话':ep(next)} ${icon('arrow')}</a>`:''}</div>
 <div class="filename">${hd?'画质跟随 B 站播放器，可在右下角切换。画面异常时可切到普通模式。':preferBasic?'此投稿在站内高清模式下可能无法播放，已默认使用普通模式。':'普通模式 · B 站外链播放器可能限制画质。'}${g.partial?'分集未列全，可查看完整合集。':''}</div></section>
 <aside></aside></div>`
 episodePanel(g,f)
 for(const button of main.querySelectorAll('[data-cinema]')){
  button.onclick=()=>{
   const selected=button.dataset.cinema==='hd'
   if(selected===hd)return
   if(preferBasic)postModes.set(ref,selected)
   else save('cinema',selected)
   route()
  }
 }
 const theater=$('#playback .theater'),screen=$('.screen'),stage=screen.querySelector('.stage'),frame=stage.querySelector('iframe')
 const frameOrigin=new URL(frame.src).origin
 const saved=document.createElement('span')
 saved.className='online-saved'
 $('.controls.online').querySelector('.cinema-modes').after(saved)
 let extReady=false,observedScreen='unknown',observedRect=null,latestOnline=null
 let reqSeq=0,pendingTarget=null,pendingExpire=0
 const defaultRect={x:41,y:172,width:1280,height:720}
 const validRect=r=>r&&Number.isFinite(r.x)&&Number.isFinite(r.y)&&Number.isFinite(r.width)&&Number.isFinite(r.height)&&r.width>=300&&r.height>=160&&r.x>=0&&r.y>=0?r:null
 const postToFrame=payload=>{try{frame.contentWindow?.postMessage(payload,frameOrigin)}catch{}}
 function requestNativeWeb(enabled){
  pendingTarget=Boolean(enabled)
  pendingExpire=Date.now()+1200
  postToFrame({type:'animestore:set-screen:1',enabled:pendingTarget,reqId:++reqSeq})
 }
 function applyTransform(){
  if(!hd||document.fullscreenElement)return
  if(screen.classList.contains('native-web')){
   frame.style.transform=''
   return
  }
  const rect=extReady&&(observedScreen==='normal'||observedScreen==='wide')&&observedRect?observedRect:defaultRect
  const width=stage.getBoundingClientRect().width
  if(width>0)frame.style.transform='scale('+(width/rect.width)+') translate('+(-rect.x)+'px,'+(-rect.y)+'px)'
 }
 function reconcile(){
  const nativeWeb=hd&&extReady&&observedScreen==='web'
  const isWide=hd&&extReady&&!nativeWeb&&observedScreen==='wide'
  theater.classList.toggle('wide',isWide)
  screen.classList.toggle('web-fullscreen',nativeWeb)
  screen.classList.toggle('native-web',nativeWeb)
  syncPageWebFullscreen(nativeWeb)
  applyTransform()
 }
 // Wait for the cross-origin document. Focusing about:blank loses keyboard
 // delivery on navigation even when the iframe remains the active element.
 const onFrameLoad=()=>{
  frame.dataset.loaded='1'
  extReady=false;observedScreen='unknown';observedRect=null;pendingTarget=null
  postToFrame({type:'animestore:hello:1'})
  reconcile()
  if(!frame.isConnected||![document.body,frame].includes(document.activeElement))return
  focusPlayback()
  frame.contentWindow.focus()
 }
 frame.addEventListener('load',onFrameLoad)
 const receive=event=>{
  if(event.source!==frame.contentWindow||event.origin!==frameOrigin)return
  const data=event.data
  if(!data||typeof data!=='object')return
  if(data.type==='animestore:progress:1'){
   if(data.bvid!==f.bvid||data.p!==f.p)return
   const {pos,dur}=data
   if(!Number.isFinite(pos)||!Number.isFinite(dur)||dur<=0||pos<0||pos>dur+1)return
   latestOnline={pos:Math.min(pos,dur),dur}
   recordProgress(f,latestOnline,g,false)
   saved.textContent='已记到 '+time(pos)
   return
  }
  if(data.type==='animestore:ready:1'){
   extReady=true
   observedScreen=data.screen||'normal'
   observedRect=validRect(data.rect)
   if(hd&&desiredWeb&&observedScreen!=='web'){
    requestNativeWeb(true)
   }else if(hd&&observedScreen==='web'){
    desiredWeb=true
   }
   reconcile()
   return
  }
  if(data.type==='animestore:screen:1'){
   extReady=true
   const prev=observedScreen
   observedScreen=data.screen||'normal'
   observedRect=validRect(data.rect)
   if(hd){
    const isWeb=observedScreen==='web'
    if(pendingTarget!==null&&Date.now()<pendingExpire){
     if(isWeb===pendingTarget){
      pendingTarget=null
      desiredWeb=isWeb
     }
    }else{
     pendingTarget=null
     if(isWeb){
      desiredWeb=true
     }else if((observedScreen==='normal'||observedScreen==='wide')&&(prev==='web'||prev==='full')){
      desiredWeb=false
     }
    }
   }
   reconcile()
   return
  }
 }
 const onKeyDown=event=>{
  if(event.key==='Escape'&&hd&&extReady&&observedScreen==='web'&&!document.fullscreenElement){
   event.preventDefault()
   desiredWeb=false
   requestNativeWeb(false)
   reconcile()
   focusPlayback()
  }
 }
 const onFullscreenChange=()=>reconcile()
 const flushOnline=()=>{if(latestOnline)recordProgress(f,latestOnline,g,true)}
 window.addEventListener('message',receive)
 window.addEventListener('pagehide',flushOnline)
 document.addEventListener('keydown',onKeyDown)
 document.addEventListener('fullscreenchange',onFullscreenChange)
 let observer
 if(hd){
  // Bilibili desktop layout at 1803 × 1360. Keep the player viewport and omit the comment composer.
  observer=new ResizeObserver(applyTransform)
  observer.observe(stage)
 }
 cleanup=()=>{
  flushOnline()
  observer?.disconnect()
  frame.removeEventListener('load',onFrameLoad)
  window.removeEventListener('message',receive)
  window.removeEventListener('pagehide',flushOnline)
  document.removeEventListener('keydown',onKeyDown)
  document.removeEventListener('fullscreenchange',onFullscreenChange)
 }
 if(!hd)desiredWeb=false
 reconcile()
 $('.open-hd').onclick=()=>{
  desiredWeb=false;syncPageWebFullscreen(false)
  detach()
  const screen=$('.screen')
  screen.innerHTML=`<div class="offline-frame"><img src="${esc(g.cover)}" referrerpolicy="no-referrer" alt=""><strong>已停止站内播放</strong><button class="primary">${icon('play')}重新在这里播放</button></div>`
  screen.querySelector('button').onclick=()=>biliPlayer(g,f)
 }
}
document.addEventListener('error',e=>{
 const im=e.target
 if(im.tagName!=='IMG'||!im.closest('.cover'))return
 if(im.src.endsWith('@480w_270h_1c.webp'))im.src=im.src.split('@')[0]
 else im.hidden=true
},true)

