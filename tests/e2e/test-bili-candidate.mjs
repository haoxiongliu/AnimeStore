import {chromium} from 'playwright'
import fs from 'node:fs'
fs.mkdirSync('research/bili-search',{recursive:true})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
try{
 const p=await browser.newPage({viewport:{width:1440,height:960}})
 p.setDefaultTimeout(8500)
 const bvs=process.argv.slice(2)
 const sample=bvs.map((arg,i)=>({title:'视频检查 '+i,id:'sample'+i,season:'2026-10',date:0,cover:'/logo.svg',alias:'',parts:[[arg.split(':')[0],Number(arg.split(':')[1]||1),null,1]]}))
 for(const g of sample)g.authors={[g.parts[0][0]]:'B 站'}
 await p.route('**/kaygez.json',r=>r.fulfill({json:sample}))
 for(const [i,arg] of bvs.entries()){
  const [bv,n='1']=arg.split(':')
  if(!/^BV[A-Za-z0-9]{10}$/.test(bv)||!/^\d+$/.test(n))throw Error('Invalid BV or page')
  const addr='http://127.0.0.1:12772/#bili/sample'+i+'-'+bv+'-'+n
  await p.goto(addr,{waitUntil:'domcontentloaded'})
  await p.waitForSelector('iframe[src*="'+bv+'"]')
  const f=p.frameLocator('iframe')
  const v=f.locator('video').first()
  await v.waitFor({state:'visible',timeout:5800}).catch(()=>{})
  await p.waitForTimeout(1600)
  try{
   const ui=await f.locator('body').innerText({timeout:3000})
   const info=await f.locator('body').evaluate(el=>({title:document.title,duration:el.querySelector('video')?.duration,parts:Array.from(el.querySelectorAll('.video-pod__item,.multi-page .list-box li,.video-episode-card,.video-pod__list .simple-base-item')).map(item=>item.innerText.trim()).slice(0,90)}))
   info.links=await f.locator('a[href*="/video/BV"]').evaluateAll(links=>Object.fromEntries(links.filter(a=>a.innerText.trim()).map(a=>[a.href.split('/video/')[1].slice(0,12),a.innerText.trim().slice(0,85)])))
   console.log(bv,info.title.slice(0,35),info.duration,info.parts.length)
   const name=bv+(n==='1'?'':'-'+n)
   fs.writeFileSync('research/bili-search/'+name+'.ui.json',JSON.stringify({...info,ui:ui.slice(0,4500)}))
   if(process.env.CHECK_FRAME&&info.duration){
    if(Number(process.env.CHECK_FRAME)>1){
     await v.evaluate((el,seconds)=>{el.currentTime=Number(seconds)},process.env.CHECK_FRAME)
     await p.waitForTimeout(1950)
    }
    await v.screenshot({path:'previews/'+name+'.jpg',quality:60,timeout:2300}).catch(()=>{})
   }
  }catch(e){console.log(bv,e.message.slice(0,60))}
 }
}finally{await browser.close()}
