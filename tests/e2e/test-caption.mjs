import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
try{
 const p=await b.newPage({viewport:{width:1440,height:920}})
 p.setDefaultTimeout(10000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.goto('http://127.0.0.1:12772/',{waitUntil:'domcontentloaded'})
 await p.locator('article').filter({hasText:'学生会也有洞！'}).first().locator('a').click()
 const v=p.locator('video')
 await p.waitForFunction(()=>document.querySelector('video')?.readyState>=2&&document.querySelector('track')?.readyState===2)
 const seek=async t=>{
  await v.evaluate((v,t)=>{v.pause();v.currentTime=t},t)
  await p.waitForFunction(()=>!document.querySelector('video').seeking&&document.querySelector('video').readyState>1)
 }
 await seek(574.8)
 const shot=async name=>{
  const box=await v.boundingBox()
  await p.screenshot({path:'previews/cue-'+name+'.png',clip:{x:Math.floor(box.x+box.width/2)-245,y:Math.floor(box.y+box.height)-205,width:490,height:205}})
 }
 const hover=async()=>{
  const box=await v.boundingBox()
  await p.mouse.move(box.x+box.width*.7,box.y+box.height-20)
  await p.waitForTimeout(350)
 }
 await hover()
 await shot('bar')
 console.log(await v.evaluate(v=>[v.currentTime,v.textTracks[0].mode,[...v.textTracks[0].activeCues].map(c=>c.text)]))
 await p.mouse.move(4,4)
 await v.evaluate(v=>{v.playbackRate=0.1;v.play()})
 await p.waitForTimeout(3150)
 await shot('quiet')
 const layer=p.locator('.fixed-subs')
 assert.match(await layer.innerText(),/那算了/)
 const pos=await layer.boundingBox()
 await hover()
 await shot('hover')
 assert.equal((await layer.boundingBox()).y,pos.y)
 await v.evaluate(v=>v.pause())
 await v.evaluate(v=>v.requestFullscreen())
 await p.waitForFunction(()=>document.querySelector('.fixed-subs')?.matches(':popover-open'))
 await shot('full')
 const full=await layer.boundingBox()
 await hover()
 assert.equal((await layer.boundingBox()).y,full.y)
 await p.evaluate(()=>document.exitFullscreen())
 await p.selectOption('#subs select','-1')
 assert.equal(await layer.textContent(),'')
 await p.selectOption('#subs select','1')
 await p.waitForFunction(()=>document.querySelector('.fixed-subs').childElementCount===2)
 console.log('Subtitles stable at',pos.y,full.y)
 assert.deepEqual(errors,[])
}finally{await b.close()}
