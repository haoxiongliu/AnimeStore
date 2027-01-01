const $=q=>document.querySelector(q), main=$('#main'), q=$('#q')
$('#edge').hidden=/\bEdg\//.test(navigator.userAgent)||!!navigator.userAgentData?.brands.some(b=>b.brand==='Microsoft Edge')
const shape={
 paused:'M8 5v14M16 5v14',
 done:'M4 12l5 5L20 6',dropped:'M5 5l14 14M19 5 5 19',following:'M5 12h14M12 5v14',
 search:'M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0',
 refresh:'M20 4v6h-6M4 20v-6h6M20 10A8.3 8.3 0 0 0 5 7m-1 7a8.3 8.3 0 0 0 15 3',
 heart:'M20.8 5.9A5.5 5.5 0 0 0 12 6.5a5.5 5.5 0 0 0-8.8-.6C-.8 11.3 7.1 17.3 12 21c4.9-3.7 12.8-9.7 8.8-15.1Z',
 play:'M6 4.6q0-2 2-1L21 11q1.5 1 0 2L8 20.4q-2 1-2-1Z',
 folder:'M2 7V5q0-1 1-1h6l3 3h9q1 0 1 1v11q0 1-1 1H3q-1 0-1-1ZM2 10h20',
 left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',back:'M20 12H4m7-7-7 7 7 7',
 sort:'M3 6h12M3 12h8m-8 6h5m10-9v11m-4-4 4 4 4-4',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 list:'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
 film:'M3 8h18M4 3h16q1 0 1 1v16H3V4q0-1 1-1Zm1 0 3 5m3-5 3 5m3-5 3 5',
 spark:'M9 4q0 9 8 9-8 0-8 8 0-8-7-8 7 0 7-9ZM18 2q0 4 4 4-4 0-4 4 0-4-4-4 4 0 4-4Z',
 arrow:'M5 12h14m-6-6 6 6-6 6',down:'m6 9 6 6 6-6'
}
const icon=k=>' <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="'+(['play','spark'].includes(k)?'currentColor':'none')+'"><path d="'+shape[k]+'"/></svg>'
document.querySelectorAll('i[data-i]').forEach(i=>i.outerHTML=icon(i.dataset.i))
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
const read=(key,fallback)=>JSON.parse(localStorage.getItem('yf.'+key)||'null')??fallback
const save=(key,v)=>localStorage.setItem('yf.'+key,JSON.stringify(v))
let lib=[], stars=new Set(read('stars',[])), recent=read('progress',{}), layout=read('layout','grid'), sort=read('shelfSort','air'), carousel=0
let hls=null,cleanup,toastTimer,routeSeq=0, slides=[], dataForHero, lastPage='home', desiredWeb=false, savedScrollY=0
function syncPageWebFullscreen(active,restoreScroll=true){
 const root=document.documentElement
 const was=root.classList.contains('web-fullscreen')
 if(active&&!was){
  savedScrollY=window.scrollY
  root.classList.add('web-fullscreen')
 }else if(!active&&was){
  root.classList.remove('web-fullscreen')
  if(restoreScroll)window.scrollTo(0,savedScrollY)
 }
}
const sections={home:'全部番剧',history:'最近观看',likes:'我的收藏',folders:'文件夹',fall:'10 月新番'}
const msg=s=>{const t=$('#toast');t.textContent=s;t.classList.add('on');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('on'),2400)}
const get=async url=>{const r=await fetch(url);if(!r.ok)throw Error('读取失败');return r.json()}
const time=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const ep=f=>f.num===null?'正片':'第 '+String(f.num).padStart(2,'0')+' 话'
const count=g=>{let n=new Set(g.files.map(f=>f.num)).size;return g.files[0].num===null?(g.files.length===1?'电影':g.files.length+' 个版本'):n===1?ep(g.files[0]):n+' 话'}
const last=g=>g.files.filter(f=>recent[f.id]).sort((a,b)=>recent[b.id].at-recent[a.id].at)[0]
const playFile=g=>last(g)||g.files[0]
const ratio=f=>{let p=recent[f.id];return p?.dur>0?Math.min(p.pos/p.dur,1)*100:0}
function recordProgress(file,entry,group,flush=false){
 recent=read('progress',{})
 const prev=recent[file.id]
 const next={...entry,at:Date.now()}
 if(prev?.dur>0&&!(next.dur>0)){next.pos=prev.pos;next.dur=prev.dur}
 recent[file.id]=next
 save('progress',recent)
 if(typeof syncEpisodeProgress==='function')syncEpisodeProgress(group,file,next,flush)
}
window.addEventListener('storage',event=>{
 if(event.key!=='yf.progress')return
 recent=read('progress',{})
 const page=$('#playback')?playbackShelf():location.hash.slice(1)||'home'
 if(['home','likes','history'].includes(page)&&main.querySelector('.collection,.empty'))library(page)
})
const heart=g=>`<button data-star="${favoriteIds(g.id)[0]}" class="icon favorite ${isFavorite(g.id)?'liked':''}" aria-label="收藏 ${esc(g.title)}" aria-pressed="${isFavorite(g.id)}" title="${isFavorite(g.id)?'取消收藏':'收藏'}">${icon('heart')}</button>`
const watch=f=>(f.online?'#bili/':'#watch/')+f.id
function hero(){
 const g=slides[carousel], f=playFile(g), p=recent[f.id]
 const meta=f.online?[shortEp(f),'B 站',f.label?.match(/分段 \d+$/)?.[0]||'']:
  [p||g.pair?ep(f):count(g),f.group||'本地视频',f.name.split('.').pop().toUpperCase()]
 const done=ratio(f)>97
 const action=done?'重新播放':p?.dur>0?'继续播放 '+time(p.pos):p?'继续播放':'立即播放'
 $('#hero').innerHTML=`<img class="art" referrerpolicy="no-referrer" src="${esc(g.online?g.cover:g.hero)}" alt=""><div class="wash"></div>
 <div class="feature"><div class="eyebrow">${icon(p?'clock':'spark')}${done?'已看完':p?'继续观看':'片库精选'}</div>
 <h1>${esc(g.title)}</h1><div class="meta">${meta.filter(Boolean).map(s=>'<span>'+esc(s)+'</span>').join('<b>·</b>')}</div>
 <div class="actions"><a class="primary" href="${watch(f)}">${icon('play')}${action}</a>${heart(g)}</div></div>
 <div class="dots">${slides.map((s,i)=>`<button aria-label="切换到${esc(s.title)}" class="${i===carousel?'active':''}" data-slide="${i}"></button>`).join('')}</div>
 <div class="arrows"><button aria-label="上一部" class="icon" data-slide="${(carousel+slides.length-1)%slides.length}">${icon('left')}</button><button class="icon" aria-label="下一部" data-slide="${(carousel+1)%slides.length}">${icon('right')}</button></div>`
}
function folders(groups){
 const all=groups.flatMap(g=>g.files), sep='\\', parts=location.hash.split('/').slice(1).map(decodeURIComponent), prefix=parts.length?parts.join(sep)+sep:''
 const rows=all.filter(f=>f.rel.startsWith(prefix)), dirs=new Map(), entries=[]
 for(const f of rows){
  const rel=f.rel.slice(prefix.length)
  if(rel.includes(sep)){const title=rel.split(sep)[0];dirs.set(title,(dirs.get(title)||0)+1)}
  else entries.push(f)
 }
 const link=ps=>'#folders'+ps.map(p=>'/'+encodeURIComponent(p)).join('')
 return `<div class="crumb"><a href="#folders">${icon('folder')} Videos / anime</a>${parts.map((p,i)=>icon('right')+`<a href="${link(parts.slice(0,i+1))}">${esc(p)}</a>`).join('')}</div><div class="rows">
 ${[...dirs].map(([title,n])=>`<a href="${link([...parts,title])}">${icon('folder')}<span>${esc(title)}</span><small>${n} 个视频</small>${icon('right')}</a>`).join('')}
 ${entries.map(f=>`<a href="${watch(f)}">${icon('film')}<span>${esc(f.name)}</span>${icon('play')}</a>`).join('')}</div>`
}
function detach(){
 if(cleanup)cleanup();cleanup=null
 hls?.destroy();hls=null
 const v=$('video');if(v){v.pause();v.removeAttribute('src');v.load()}
}
// Cross-origin players handle their own shortcuts only while their frame has focus.
function focusPlayback(){
 const media=$('#playback .screen video, #playback .screen iframe')
 if(media?.tagName==='IFRAME'&&!media.dataset.loaded)return
 if(media&&document.activeElement!==media)media.focus({preventScroll:true})
}
document.addEventListener('click',event=>{
 if(!event.detail||!$('#playback')||event.target.closest('input,textarea,select,label,[contenteditable],a,video,iframe,[role="slider"]'))return
 if(!window.getSelection()?.isCollapsed)return
 focusPlayback()
})
document.addEventListener('focusout',event=>{
 if(!event.target.matches('input,textarea,select,[contenteditable]')||event.relatedTarget)return
 requestAnimationFrame(()=>{if(document.activeElement===document.body)focusPlayback()})
})
function fixedSubtitles(video){
 const layer=document.createElement('div')
 layer.className='fixed-subs'
 video.after(layer)
 let current
 function draw(){
  layer.replaceChildren()
  if(!current||current.track.mode!=='hidden')return
  for(const cue of current.track.activeCues||[]){
   const line=document.createElement('div')
   line.append(cue.getCueAsHTML())
   layer.append(line)
  }
 }
 function display(){
  // Keep the browser's own fullscreen controls. A manual popover puts the
  // captions above the fullscreen video without taking keyboard focus.
  const fullscreen=document.fullscreenElement===video
  if(fullscreen&&layer.showPopover){
   layer.popover='manual'
   if(!layer.matches(':popover-open'))layer.showPopover()
  }else layer.removeAttribute('popover')
  if(current){
   current.track.mode=(fullscreen&&!layer.showPopover)||document.pictureInPictureElement===video?'showing':'hidden'
   draw()
  }
 }
 function clear(){
  if(current){
   current.track.oncuechange=null
   current.track.mode='disabled'
   current.remove()
   current=null
  }
  layer.replaceChildren()
 }
 document.addEventListener('fullscreenchange',display)
 video.addEventListener('enterpictureinpicture',display)
 video.addEventListener('leavepictureinpicture',display)
 return {
  select(url,label){
   clear()
   if(!url)return
   current=document.createElement('track')
   current.kind='subtitles'
   current.label=label
   current.src=url
   current.onerror=()=>msg('这条字幕暂时无法载入')
   current.onload=draw
   video.append(current)
   current.track.oncuechange=draw
   display()
  },
  dispose(){
   clear()
   document.removeEventListener('fullscreenchange',display)
   video.removeEventListener('enterpictureinpicture',display)
   video.removeEventListener('leavepictureinpicture',display)
   layer.remove()
  }
 }
}
async function player(g,f,token){
 desiredWeb=false
 syncPageWebFullscreen(false,false)
 const others=g.files.filter(x=>x.id!==f.id&&x.num===f.num)
 const next=g.files.find(x=>x.num!==null&&x.num>f.num&&x.group===f.group)||g.files.find(x=>x.num>f.num)
 $('#playback').innerHTML=`<div class="watchtitle"><a class="icon" href="#${lastPage}" title="收起播放器">${icon('back')}</a><h2>${esc(g.title)}</h2><span>${ep(f)}</span>${biliUpdate(g)}${heart(g)}</div>
 <div class="theater"><section><div class="screen"><video controls playsinline preload="auto"></video><div id="state">正在准备视频…</div></div>
 <div class="controls"><span id="format"></span><span id="rate">1×</span><label id="aud">音轨 <select aria-label="音轨"></select></label><label id="subs">字幕 <select aria-label="字幕"></select></label>
 ${next?`<a href="${watch(next)}">下一话 ${icon('arrow')}</a>`:''}</div>
 <div class="filename">${icon('folder')}<span>${esc(f.rel)}</span></div></section>
 <aside></aside></div>`
 episodePanel(g,f)
 focusPlayback()
 const v=$('video'), state=$('#state'),sub=$('#subs select'),audio=$('#aud select')
 const status=s=>{state.textContent=s;state.hidden=!s}
 const info=await get('/info/'+f.id);if(token!==routeSeq)return
 const pref=read('subLabel',''), audPref=read('audioLabel','')
 $('#format').textContent=info.height+'p · '+info.codec
 let pick=info.subs.findIndex(s=>s.label===pref)
 if(pick===-1)pick=info.subs.findIndex(s=>/简|簡|chs|hans|simplified/i.test(s.label))
 if(pick===-1)pick=info.subs.findIndex(s=>/中|繁|chi|cht/i.test(s.label))
 sub.add(new Option(info.subs.length?'关闭':'无外挂或内封字幕','-1'))
 info.subs.forEach((s,i)=>sub.add(new Option(s.label,i)))
 sub.value=String(pref==='off'||!info.subs.length?-1:Math.max(pick,0))
 sub.disabled=!info.subs.length
 info.audio.forEach((s,i)=>audio.add(new Option(s.label,i)))
 audio.value=String(Math.max(0,info.audio.findIndex(s=>s.label===audPref)))
 $('#aud').hidden=info.audio.length<2
 const captions=fixedSubtitles(v)
 function applyTrack(){
  captions.select(+sub.value<0?null:'/sub/'+f.id+'/'+sub.value,info.subs[+sub.value]?.label)
 }
 sub.onchange=()=>{save('subLabel',info.subs[+sub.value]?.label||'off');applyTrack()}
 let start=recent[f.id]?.pos||0,ready=false,lastSave=0
 if(start>=info.duration-10)start=0
 function store(flush=false){
  if(!ready||v.currentTime<1||v.seeking)return
  recordProgress(f,{pos:v.currentTime,dur:info.duration},g,flush);lastSave=Date.now()
 }
 v.ontimeupdate=()=>{if(Date.now()-lastSave>2000)store(false)}
 v.onpause=()=>store(true);v.onended=()=>store(true)
 v.onratechange=()=>$('#rate').textContent=Number(v.playbackRate.toFixed(2))+'×'
 v.onwaiting=()=>status('缓冲中…');v.oncanplay=()=>status('');v.onplaying=()=>{ready=true;status('')}
 v.onloadedmetadata=()=>{if(start>0)v.currentTime=start;v.play().catch(()=>{if(token===routeSeq)status('')})}
 const fail=()=>status('暂时无法播放，请刷新重试')
 function load(force=false){
  ready=false;hls?.destroy();hls=null
  if(info.direct&&!force){v.onerror=()=>load(true);v.src='/file/'+f.id}
  else if(Hls.isSupported()){
   v.onerror=fail
   hls=new Hls({startPosition:start,maxBufferLength:24,maxMaxBufferLength:42,backBufferLength:30,maxBufferSize:32e6,capLevelToPlayerSize:false})
   hls.on(Hls.Events.ERROR,(_,d)=>{if(d.fatal)fail()})
   hls.loadSource('/stream/'+f.id+'/'+(audio.value||0)+'.m3u8')
   hls.attachMedia(v)
  }else fail()
  applyTrack()
 }
 audio.onchange=()=>{save('audioLabel',info.audio[+audio.value].label);start=v.currentTime;load(true)}
 const onHide=()=>store(true)
 window.addEventListener('pagehide',onHide)
 cleanup=()=>{store(true);ready=false;captions.dispose();window.removeEventListener('pagehide',onHide);v.onerror=null}
 load()
}
function playbackShelf(){
 return ['likes','history'].includes(lastPage)?lastPage:'home'
}
function redrawShelf(){
 if($('#playback'))library(playbackShelf(),true)
 else route()
}
function route(){
 detach();const token=++routeSeq
 let [page,id]=location.hash.slice(1).split('/')
 $('#edge').href='microsoft-edge:'+location.origin+'/'+location.hash
 if(page==='watch'||page==='bili'){
  const g=(page==='watch'?lib:online).find(g=>g.files.some(f=>f.id===id))
  if(g){
   const f=g.files.find(f=>f.id===id);document.title=g.title+' · '+shortEp(f)+' - AnimeStore'
   if(!$('#playback')){
    $('#hero')?.remove()
    main.insertAdjacentHTML('afterbegin','<section id="playback" aria-label="播放器"></section>')
   }
   document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+playbackShelf()))
   if(f.online)biliPlayer(g,f)
   else player(g,f,token).catch(()=>{if(token===routeSeq)$('#state').textContent='读取失败，请检查本地文件。'})
   library(playbackShelf(),true)
   return
  }
 }
 desiredWeb=false
 syncPageWebFullscreen(false,false)
 $('#playback')?.remove()
 if(!Object.hasOwn(sections,page))page='home'
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('active',a.hash==='#'+page))
 q.placeholder=page==='fall'?'搜索新番、中日文名':'搜索番剧、字幕组'
 document.title=sections[page]+' · AnimeStore'
 if(page==='fall')return renderFall(token)
 library(page)
}
async function scan(reload){
 try{
  const [local,catalog,season,feed]=await Promise.all([get('/library'),get('/kaygez.json').catch(()=>null),get('/fall.json').catch(()=>null),get('/tracking')])
  tracking=feed
  for(const {progress} of Object.values(feed.archived||{})){
   if(progress&&!recent[progress.file])recent[progress.file]={pos:progress.pos,dur:progress.dur,at:progress.at}
  }
  for(const row of feed.rows){
   const [year,month]=row.season.split('-')
   seasonLabels[row.season]=year+' '+({'01':'冬','04':'春','07':'夏','10':'秋'}[month])+'季'
  }
  if(season)fall=season
  if(catalog)online=streaming(catalog)
  lib=local.map(g=>({...g,season:classify(g)}))
  pairSources()
  gaps=catalog?unavailableShows(feed.rows):[]
  if(typeof syncAllProgress==='function')syncAllProgress(feed.progress||{})
  redrawShelf()
  if(reload===true)msg('已扫描本地 · '+lib.length+' 部番剧')
  return true
 }catch(e){msg('未能连接本地服务')}
}
window.addEventListener('hashchange',()=>{
 if(!/^#(watch|bili)\//.test(location.hash)){q.value='';carousel=0}
 route();scrollTo(0,0)
})
document.addEventListener('click',e=>{
 const b=e.target.closest('button')
 if($('#playback')&&e.target.closest('article a,.eps a')?.hash===location.hash){e.preventDefault();scrollTo(0,0);focusPlayback();return}
 if(!b){if(e.target.closest('nav a,.brand')){q.value='';if(e.target.closest('a').hash==='#home'){shelfTab='following';stateFilter='following'}if(e.target.closest('a').hash===location.hash)route()}return}
 const {slide,star,view}=b.dataset
 if(slide!==undefined){carousel=+slide;hero()}
 if(star){
  const on=!isFavorite(star)
  if(on)stars.add(star)
  else for(const id of favoriteIds(star))stars.delete(id)
  save('stars',[...stars])
  if((location.hash==='#likes'||($('#playback')&&lastPage==='likes'))&&!on)redrawShelf()
  document.querySelectorAll('[data-star="'+star+'"]').forEach(x=>{x.classList.toggle('liked',on);x.setAttribute('aria-pressed',on);x.title=on?'取消收藏':'收藏'})
 }
 if(view){layout=view;save('layout',view);redrawShelf()}
 if(b.id==='refresh')scan(true)
})
q.oninput=()=>{
 if(!tracking)return
 if(location.hash.startsWith('#folders'))history.replaceState(null,'','#home')
 redrawShelf()
}
document.addEventListener('keydown',e=>{if(e.key==='/'&&!$('video')&&document.activeElement!==q){e.preventDefault();q.focus()}})
scan(false)

let fall,scope='10',filter='miss',chosen=new Set(read('picks',[]))
function out(url,title,cls=''){
 return `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>`
}
const bv=s=>'https://www.bilibili.com/video/'+s
function withCheckedParts(s){
 const g=online.find(g=>g.checked&&g.season==='2026-10'&&g.title===s.title)
 if(!s.links||!g)return s
 const eps={...s.eps}
 for(const f of g.files)if(f.num!=null)eps[f.num]=f.bvid+'/?p='+f.p
 const ranges=[]
 for(const n of Object.keys(eps).map(Number).sort((a,b)=>a-b)){
  const last=ranges.at(-1)
  if(last&&last[1]+1===n)last[1]=n
  else ranges.push([n,n])
 }
 return {...s,eps,coverage:ranges.map(([a,b])=>a===b?String(a):a+'–'+b).join('、')||s.coverage}
}
async function renderFall(token){
 lastPage='fall'
 if(!fall)try{fall=await get('/fall.json')}catch{main.textContent='无法读取秋番表';return}
 if(token!==routeSeq)return
 const term=q.value.trim().toLowerCase(), pool=fall.filter(s=>scope==='all'||s.date.startsWith(scope)).map(withCheckedParts)
 const status=s=>s.future?'future':!s.links?'miss':s.coverage.startsWith('1–')&&!s.coverage.includes('、')?'have':'part'
 const tabs={miss:'未找到',part:'仅查到部分集数',have:'从首话连续',future:'未开播',all:'全部',mine:'已选'}
 const match=(s,k)=>k==='all'||(k==='mine'?chosen.has(s.no):status(s)===k)
 const matches=pool.filter(s=>!term||(s.title+s.jp+(s.note||'')+JSON.stringify(s.links||[])).toLowerCase().includes(term))
 const show=matches.filter(s=>term||match(s,filter))
 const local=lib.find(g=>g.title==='学生会也有洞！')
 const count=k=>pool.filter(s=>match(s,k)).length
 const can=s=>!s.links&&!s.future
 main.innerHTML=`<section class="fallhead">
 <div class="falltop"><h2>2026 秋季新番</h2><select id="scope" aria-label="开播范围"><option value="10">仅 10 月开播</option><option value="all">整个秋季（9–12 月）</option></select></div>
 <p>${out('https://www.kansou.me/archive/2026_autumn.html','Kansou ↗')} 收录 ${pool.length} 部，${out('https://space.bilibili.com/690151424/video','KAYGEZ ↗')} 有投稿 ${pool.filter(s=>s.links).length} 部。核对截至 2026 年 12 月 28 日。</p>
 <div class="jump">${out('https://space.bilibili.com/690151424/lists/9849749?type=season','KAYGEZ 十月合集 ↗')}${out('https://space.bilibili.com/690151424/lists/9849827?type=season','十月补档 ↗')}${out(bv('BV1jbpq6tE7V'),'从合集首个视频进入 ↗')}</div>
 </section>
 <div class="falltools"><div class="filters">${Object.entries(tabs).filter(([k])=>k!=='future'||count(k)).map(([k,t])=>`<button data-tab="${k}" class="${!term&&filter===k?'active':''}">${t} <b>${count(k)}</b></button>`).join('')}</div>
 <button id="copy" class="primary">复制片单（${chosen.size}）</button></div>
 <p class="guide">${term?'搜索结果包含全部状态。':''}按公开标题和分 P 编号核对，未逐集试看。连续编号不代表已完结。只可勾选未找到的作品，勾选不会开始下载。</p>
 <div class="fallrows">${show.map(s=>`<div class="showrow">
 <div class="sel">${can(s)?`<input type="checkbox" data-pick="${s.no}" aria-label="选择${esc(s.title)}" ${chosen.has(s.no)?'checked':''}>`:icon('film')}</div>
 <time>${esc(s.date)}</time><div class="showname"><strong>${esc(s.title)}</strong>
 <small>${s.official?out(s.official,s.jp+' ↗'):esc(s.jp)}</small>
 ${s.note?out('https://mikanani.me/Home/Search?searchstr='+encodeURIComponent(s.query),s.note+' ↗','release'):''}
 ${s.links?`<details><summary>查到第 ${esc(s.coverage)} 话 · ${s.links.length} 个投稿</summary><div class="epjump">${Object.entries(s.eps).map(([k,u])=>out(bv(u),String(k).padStart(2,'0'))).join('')}</div>${s.links.filter(x=>!Object.values(s.eps).some(u=>u.startsWith(x[1]))).map(x=>out(bv(x[1]),x[0]+' ↗','release')).join('')}</details>`:''}</div>
 <div class="jumpend">${s.no===31&&local?`<a href="${watch(playFile(local))}">本地播放</a>`:''}
 ${s.links?fallLink(s):s.future?'<small>未开播</small>':out('https://space.bilibili.com/690151424/search/video?keyword='+encodeURIComponent(s.title.split(' / ')[0]),'复查投稿 ↗')}</div>
 </div>`).join('')||'<div class="empty">暂时没有符合条件的作品</div>'}</div>
 <footer>已读取 752 条公开投稿 · 3 个索引位未返回 · 部分中文名为暂译</footer>`
 $('#scope').value=scope
 $('#scope').onchange=e=>{scope=e.target.value;if(filter==='future')filter='miss';renderFall(token)}
 document.querySelectorAll('[data-tab]').forEach(el=>el.onclick=()=>{filter=el.dataset.tab;q.value='';renderFall(token)})
 document.querySelectorAll('[data-pick]').forEach(el=>el.onchange=()=>{
  const k=+el.dataset.pick;if(el.checked)chosen.add(k);else chosen.delete(k)
  save('picks',[...chosen]);renderFall(token)
 })
 $('#copy').onclick=async()=>{
  if(!chosen.size)return msg('先勾选想看的番剧')
  const list=fall.filter(s=>can(s)&&chosen.has(s.no)).map(s=>s.title+(s.no===31?'（只补第 3 话起）':'')).join('\n')
  try{await navigator.clipboard.writeText(list);msg('片单已复制，可粘贴到聊天里')}catch{prompt('复制片单',list)}
 }
}

function fallLink(s){
 const g=online.find(g=>g.season==='2026-10'&&g.title===s.title)
 return g?'<a class="go" href="'+watch(playFile(g))+'">站内播放</a>':out(bv(s.links[0][1]),'去 B 站 ↗','go')
}
