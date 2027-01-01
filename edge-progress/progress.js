// No storage, background worker, cookie access or network requests.
(()=>{
 const home='http://127.0.0.1:12772'
 if(window===top||parent!==top||location.ancestorOrigins?.[0]!==home)return
 const embedded=location.hostname==='player.bilibili.com'
 let lastVideo=null,lastTime=-1,lastDuration=0
 function report(event){
  const v=event.target
  if(!(v instanceof HTMLVideoElement)||v.seeking||v.readyState<1||!v.videoWidth)return
  const pos=v.currentTime,dur=v.duration
  if(!Number.isFinite(pos)||!Number.isFinite(dur)||dur<=0||pos<0||pos>dur+1)return
  if(pos<1&&lastVideo!==v&&!v.ended)return
  if(event.type==='timeupdate'&&lastVideo===v&&lastTime===Math.floor(pos)&&lastDuration===dur)return
  const params=new URLSearchParams(location.search)
  const bvid=embedded?params.get('bvid'):location.pathname.split('/')[2]
  const p=Number(params.get('p')||1)
  if(!/^BV[0-9A-Za-z]{10}$/.test(bvid)||!Number.isSafeInteger(p)||p<1)return
  lastVideo=v;lastTime=Math.floor(pos);lastDuration=dur
  parent.postMessage({type:'animestore:progress:1',bvid,p,pos:v.ended?dur:pos,dur},home)
 }
 for(const type of ['timeupdate','pause','seeked','ended'])document.addEventListener(type,report,true)

 // Screen state sync (native Bilibili web-fullscreen / wide / fullscreen).
 const validScreens=new Set(['normal','wide','web','full'])
 let lastScreen='',lastRectKey='',pendingWeb=null,pendingReqId=0,pendingClicked=false,pendingTimer=0,pendingPoll=0,rectTimer=0

 function readScreen(){
  if(document.fullscreenElement)return 'full'
  if(embedded)return 'normal'
  const c=document.querySelector('.bpx-player-container')
  const raw=c?.getAttribute('data-screen')
  if(validScreens.has(raw))return raw
  if(document.body?.classList.contains('webscreen-fix'))return 'web'
  return 'normal'
 }

 function readRect(screen){
  if(embedded||screen==='web'||screen==='full')return null
  const el=document.querySelector('.bpx-player-video-area')||document.querySelector('.bpx-player-video-wrap video')||document.querySelector('video')
  if(!el)return null
  const r=el.getBoundingClientRect()
  if(r.width<300||r.height<160||r.left<0||r.top<0)return null
  return {
   x:Math.round(r.left*2)/2,
   y:Math.round(r.top*2)/2,
   width:Math.round(r.width*2)/2,
   height:Math.round(r.height*2)/2
  }
 }

 function sendScreen(type,force=false,reqId=0){
  const screen=readScreen()
  const rect=readRect(screen)
  const rectKey=rect?`${rect.x},${rect.y},${rect.width},${rect.height}`:''
  if(!force&&type==='animestore:screen:1'&&screen===lastScreen&&rectKey===lastRectKey)return
  lastScreen=screen;lastRectKey=rectKey
  parent.postMessage({type,screen,rect,embedded,reqId},home)
 }

 function scheduleRectRefresh(){
  clearTimeout(rectTimer)
  rectTimer=setTimeout(()=>sendScreen('animestore:screen:1'),120)
 }

 function clearPending(){
  pendingWeb=null;pendingReqId=0;pendingClicked=false
  clearTimeout(pendingTimer);pendingTimer=0
  clearInterval(pendingPoll);pendingPoll=0
 }

 function applyPendingWeb(){
  if(pendingWeb===null||embedded)return
  const want=pendingWeb,reqId=pendingReqId
  const isWeb=readScreen()==='web'
  if(isWeb===want){
   clearPending()
   sendScreen('animestore:screen:1',true,reqId)
   return
  }
  if(pendingClicked)return
  const btn=document.querySelector('.bpx-player-ctrl-web')
  if(!btn)return
  pendingClicked=true
  btn.click()
  requestAnimationFrame(()=>{
   if((readScreen()==='web')===want){
    clearPending()
    sendScreen('animestore:screen:1',true,reqId)
   }else{
    sendScreen('animestore:screen:1',false,reqId)
   }
  })
 }

 let bodyObserver=null,bodyWait=null
 function watchBody(){
  if(!document.body||bodyObserver)return
  bodyObserver=new MutationObserver(()=>{
   sendScreen('animestore:screen:1')
   scheduleRectRefresh()
   applyPendingWeb()
  })
  bodyObserver.observe(document.body,{attributes:true,attributeFilter:['class']})
  if(bodyWait){bodyWait.disconnect();bodyWait=null}
 }

 if(!embedded){
  // Attribute-filtered subtree observer survives Bilibili container replacements with minimal overhead.
  const screenObserver=new MutationObserver(()=>{
   sendScreen('animestore:screen:1')
   scheduleRectRefresh()
   applyPendingWeb()
  })
  screenObserver.observe(document.documentElement,{attributes:true,subtree:true,attributeFilter:['data-screen']})
  watchBody()
  if(!document.body){
   bodyWait=new MutationObserver(()=>watchBody())
   bodyWait.observe(document.documentElement,{childList:true})
  }
  document.addEventListener('DOMContentLoaded',()=>{
   watchBody()
   applyPendingWeb()
   sendScreen('animestore:ready:1',true)
  },{once:true})
  window.addEventListener('load',()=>{
   watchBody()
   applyPendingWeb()
   sendScreen('animestore:ready:1',true)
  },{once:true})
 }else{
  window.addEventListener('load',()=>sendScreen('animestore:ready:1',true),{once:true})
  document.addEventListener('keydown',event=>{
   if(event.key==='Escape'&&!document.fullscreenElement){
    parent.postMessage({type:'animestore:escape:1'},home)
   }
  },true)
 }

 document.addEventListener('fullscreenchange',()=>{
  sendScreen('animestore:screen:1',true)
  scheduleRectRefresh()
 })

 window.addEventListener('message',event=>{
  if(event.source!==parent||event.origin!==home)return
  const data=event.data
  if(!data||typeof data!=='object')return
  if(data.type==='animestore:hello:1'){
   watchBody()
   sendScreen('animestore:ready:1',true)
  }else if(data.type==='animestore:set-screen:1'&&!embedded){
   clearPending()
   pendingWeb=Boolean(data.enabled)
   pendingReqId=Number(data.reqId)||0
   pendingTimer=setTimeout(clearPending,8000)
   pendingPoll=setInterval(applyPendingWeb,120)
   applyPendingWeb()
  }
 })

 sendScreen('animestore:ready:1',true)
})()
