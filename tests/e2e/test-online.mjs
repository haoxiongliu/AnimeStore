import {chromium} from 'playwright'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const ext=process.env.SPEED_EXT_DIR||''
const hasExt=Boolean(ext&&fs.existsSync(ext))
const ctx=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,viewport:{width:1440,height:920},...(hasExt?{ignoreDefaultArgs:['--disable-extensions'],args:['--mute-audio','--disable-extensions-except='+ext,'--load-extension='+ext]}:{args:['--mute-audio']})})
try{
const p=await ctx.newPage(),wait=ms=>p.waitForTimeout(ms)
p.on('pageerror',e=>console.log('page error',e.message.slice(0,120)))
p.setDefaultTimeout(9000)
await p.goto('http://127.0.0.1:12772/',{waitUntil:'domcontentloaded'})
await p.waitForSelector('article')
console.log('total',await p.locator('article').count(),await p.locator('.season h2').allInnerTexts())
await wait(1400)
await p.screenshot({path:'previews/site.jpg'})
for(let width of [1920,1440,1280,1024,851,390]){
 await p.setViewportSize({width,height:900})
 console.log(width,await p.evaluate(()=>[document.body.scrollWidth,getComputedStyle(document.querySelector('.grid')).gridTemplateColumns.split(' ').length,document.querySelector('.bar').scrollWidth-document.querySelector('.bar').clientWidth]))
}
await p.setViewportSize({width:1440,height:920})
await p.fill('#q','缎带英雄')
assert.equal(await p.locator('article[data-origin=both]').count(),1)
await p.fill('#q','药屋少女')
await p.locator('article').filter({hasText:'第三季'}).locator('a').first().click()
async function report(name){
 const f=p.frameLocator('.screen iframe')
 await f.locator('video').first().waitFor({state:'attached'})
 await wait(2600)
 console.log(name,await p.title(),await p.locator('iframe').getAttribute('src'),await f.locator('video').first().evaluate(v=>[v.duration,v.currentTime,v.paused,v.playbackRate]),(await f.locator('body').innerText()).slice(0,150))
}
await report('P1')
await p.locator('.eps a').nth(2).click()
await report('P3')
if(hasExt){
 const pop=await ctx.newPage()
 await pop.goto("chrome-extension://jpbjcnkcffbooppibceonlgknpkniiff/popup.html")
 await pop.getByText('2.00',{exact:true}).first().click({timeout:3500})
 await wait(400);await pop.close();await p.bringToFront()
 await report('speed')
}
await p.fill('#q','世界最强的魔女')
await p.locator('article a').first().click()
await report('popular')
await wait(3400)
await p.screenshot({path:'previews/online.jpg'})
await p.locator('nav a').first().click()
await p.fill('#q','学生会也有洞')
console.log('local',await p.locator('article').count())
await p.locator('article a').first().click()
await wait(2400)
console.log('local test',await p.locator('video').evaluate(v=>[v.currentTime,v.playbackRate,v.readyState,v.textTracks[0]?.mode]))
}finally{await ctx.close()}
