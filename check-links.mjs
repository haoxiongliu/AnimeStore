// Run in an isolated Edge profile. Only probe known Bilibili episode URLs.
import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
const items=JSON.parse(readFileSync(0,'utf8'))
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
const deadline=Date.now()+36000
const results=[]
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 const base='http://127.0.0.1:12772/'
 await page.route(base,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><body></body>'}))
 await page.goto(base)
 async function probe(item,basic){
  const {bv,p,cid,canonical}=item
  const url=new URL(basic?'https://player.bilibili.com/player.html':'https://www.bilibili.com/video/'+bv+'/')
  if(basic)url.search=new URLSearchParams({bvid:bv,p,...(cid?{cid}:{}),danmaku:1,autoplay:1})
  else if(p!==1||!canonical)url.searchParams.set('p',p)
  await page.evaluate(src=>{
   const frame=document.createElement('iframe')
   frame.sandbox='allow-scripts allow-same-origin allow-presentation'
   frame.allow='autoplay; fullscreen; picture-in-picture'
   frame.width=1803;frame.height=1360;frame.src=src
   document.body.replaceChildren(frame)
  },url.href)
  try{
   const frame=await (await page.locator('iframe').elementHandle({timeout:1500})).contentFrame()
   if(!frame)return 'unknown'
   await frame.waitForURL(u=>u.origin===url.origin&&u.pathname===url.pathname,{waitUntil:'commit',timeout:3800})
   const handle=await frame.waitForFunction(()=>{
    const txt=(document.body?.innerText||'').slice(0,420)
    if(/视频不见了|视频内容已被UP主删除|视频已失效|该视频不存在/.test(txt))return 'missing'
    const v=document.querySelector('video')
    if(!v||!Number.isFinite(v.duration)||v.duration<=0||v.readyState<2)return false
    if(v.duration>=120)return 'ok'
    if(v.duration<30)return 'short'
    return 'unknown'
   },null,{timeout:4500,polling:160})
   return await handle.jsonValue()
  }catch{return 'unknown'}
  finally{await page.locator('iframe').evaluateAll(els=>els.forEach(e=>e.remove()))}
 }
 for(const item of items){
  if(Date.now()>deadline)break
  if(!/^BV[a-zA-Z0-9]{10}$/.test(item.bv)||!Number.isInteger(item.p)||item.p<1)continue
  const hd=await probe(item,false)
  const basic=hd==='missing'||hd==='short'||item.basic?await probe(item,true):null
  results.push({id:item.bv+':'+item.p,hd,basic})
  await page.waitForTimeout(600)
 }
}finally{await browser.close()}
console.log(JSON.stringify(results))
