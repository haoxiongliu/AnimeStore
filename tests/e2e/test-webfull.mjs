import {chromium} from 'playwright'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const url='http://127.0.0.1:12772/#bili/k404d810499a10f-BV1wC2Vz5EvG-1'
const ext=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../../edge-progress')
const ctx=await chromium.launchPersistentContext('',{
 channel:'msedge',headless:true,viewport:{width:1440,height:920},
 ignoreDefaultArgs:['--disable-extensions'],
 args:['--mute-audio','--disable-extensions-except='+ext,'--load-extension='+ext]
})
try{
 const p=await ctx.newPage()
 p.setDefaultTimeout(15000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.goto(url,{waitUntil:'domcontentloaded'})
 const screen=p.locator('.screen'),frame=p.frameLocator('.screen iframe'),v=frame.locator('video').first()
 await v.waitFor({state:'visible'})
 await p.waitForTimeout(2200)

 // Confirm no extra AnimeStore web-fullscreen buttons exist
 assert.equal(await p.locator('[data-webfull], .exit-webfull, .fit-recovery').count(),0)
 await p.waitForSelector('.online-saved:not(:empty)')
 console.log('Progress saved:',await p.locator('.online-saved').innerText())

 const checkAligned=async label=>{
  const tBox=await screen.boundingBox()
  const fr=await p.locator('.screen iframe').evaluate(el=>({r:el.getBoundingClientRect().toJSON(),w:el.offsetWidth}))
  const vr=await v.evaluate(el=>el.getBoundingClientRect().toJSON())
  const scale=fr.w>0?fr.r.width/fr.w:1
  const visual={x:fr.r.x+vr.x*scale,y:fr.r.y+vr.y*scale,width:vr.width*scale,height:vr.height*scale}
  const delta=['x','y','width','height'].map(k=>Math.round(visual[k]-tBox[k]))
  console.log('Aligned',label,delta)
  for(const d of delta)assert.ok(Math.abs(d)<=4,`${label} misaligned: ${delta}`)
 }
 await checkAligned('normal-initial')

 // 1. Bilibili native web-fullscreen enter, resize, and Esc exit
 await frame.locator('.bpx-player-ctrl-web').evaluate(el=>el.click())
 await p.waitForFunction(()=>document.querySelector('.screen')?.classList.contains('native-web'))
 await p.waitForTimeout(350)
 assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('web-fullscreen')),true)
 let vBox=await v.boundingBox()
 assert.ok(Math.abs(vBox.width-1440)<=2&&Math.abs(vBox.height-920)<=2)

 await p.setViewportSize({width:1080,height:720})
 await p.waitForTimeout(300)
 vBox=await v.boundingBox()
 assert.ok(Math.abs(vBox.width-1080)<=2&&Math.abs(vBox.height-720)<=2)
 await p.setViewportSize({width:1440,height:920})
 await p.waitForTimeout(300)

 await p.keyboard.press('Escape')
 await p.waitForFunction(()=>!document.querySelector('.screen')?.classList.contains('web-fullscreen'))
 await p.waitForTimeout(350)
 assert.equal(await p.evaluate(()=>document.documentElement.classList.contains('web-fullscreen')),false)
 await checkAligned('after-esc')

 // 2. Web-fullscreen -> True fullscreen -> Exit fullscreen
 await frame.locator('.bpx-player-ctrl-web').evaluate(el=>el.click())
 await p.waitForFunction(()=>document.querySelector('.screen')?.classList.contains('native-web'))
 await frame.locator('.bpx-player-ctrl-full').evaluate(el=>el.click())
 await p.waitForFunction(()=>!!document.fullscreenElement)
 await p.waitForTimeout(250)
 await p.evaluate(()=>document.exitFullscreen())
 await p.waitForFunction(()=>!document.fullscreenElement&&!document.querySelector('.screen')?.classList.contains('web-fullscreen'))
 await p.waitForTimeout(350)
 await checkAligned('after-true-fullscreen')

 // 3. Bilibili wide mode toggle
 await frame.locator('.bpx-player-ctrl-wide').evaluate(el=>el.click())
 await p.waitForFunction(()=>document.querySelector('.theater')?.classList.contains('wide'))
 await p.waitForTimeout(350)
 await checkAligned('wide-mode')
 await frame.locator('.bpx-player-ctrl-wide').evaluate(el=>el.click())
 await p.waitForFunction(()=>!document.querySelector('.theater')?.classList.contains('wide'))
 await p.waitForTimeout(350)
 await checkAligned('after-wide-exit')

 // 4. Local video has no extra web-fullscreen button and clears html.web-fullscreen
 await frame.locator('.bpx-player-ctrl-web').evaluate(el=>el.click())
 await p.waitForFunction(()=>document.documentElement.classList.contains('web-fullscreen'))
 await p.evaluate(()=>{location.hash='#home'})
 await p.waitForFunction(()=>!document.documentElement.classList.contains('web-fullscreen'))
 await p.fill('#q','学生会也有洞')
 await p.locator('article').filter({hasText:'学生会也有洞'}).first().locator('a').click()
 await p.waitForFunction(()=>document.querySelector('video')?.readyState>=2)
 assert.equal(await p.locator('[data-webfull], .exit-webfull').count(),0)

 assert.deepEqual(errors,[])
 console.log('ALL WEB-FULLSCREEN TESTS PASSED')
}finally{await ctx.close()}
