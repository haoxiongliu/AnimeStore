import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const ext=process.env.SPEED_EXT_DIR||''
const hasExt=Boolean(ext&&fs.existsSync(ext))
const ctx=await chromium.launchPersistentContext('',{channel:'msedge',headless:true,viewport:{width:1440,height:920},...(hasExt?{ignoreDefaultArgs:['--disable-extensions'],args:['--mute-audio','--disable-extensions-except='+ext,'--load-extension='+ext]}:{args:['--mute-audio']})})
try {
 const p=await ctx.newPage()
 p.setDefaultTimeout(10000)
 p.on('pageerror',e=>console.log(e.message.slice(0,140)))
 await p.goto('http://127.0.0.1:12772/#bili/kaed9d857a09abe-BV1N2pg6wEAM-1',{waitUntil:'domcontentloaded'})
 const screen=p.locator('.screen'), frame=p.frameLocator('.screen iframe'),v=frame.locator('video').first()
 async function verify(){
  await v.waitFor({state:'visible'})
  await p.waitForTimeout(1700)
  const box=await screen.boundingBox(),video=await v.boundingBox()
  const pos=await v.evaluate(e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height,e.currentTime,e.playbackRate]})
  console.log('layout',pos,await screen.evaluate(e=>[e.scrollLeft,e.scrollTop]),'delta',Object.keys(box).map(k=>Math.round(video[k]-box[k])))
  assert.equal(await screen.evaluate(e=>e.scrollTop),0)
  assert.equal(new URL(p.url()).host,'127.0.0.1:12772')
  assert.equal(await p.locator('.screen iframe').count(),1)
 }
 await verify()
 await p.screenshot({path:'previews/hd-test.jpg'})
 if(hasExt){
  const popup=await ctx.newPage()
  await popup.goto("chrome-extension://jpbjcnkcffbooppibceonlgknpkniiff/popup.html")
  await popup.getByText('2.00',{exact:true}).first().click({timeout:3500})
  await popup.close()
  await p.bringToFront()
 }
 await p.setViewportSize({width:1920,height:1080})
 await verify()
 if(hasExt)assert.equal(await v.evaluate(e=>e.playbackRate),2)
 await p.locator('.eps a').nth(2).click()
 await verify()
 assert.match(await p.locator('iframe').getAttribute('src'),/p=3$/)
 await p.getByRole('button',{name:'普通',exact:true}).click()
 assert.match(await p.locator('iframe').getAttribute('src'),/player.bilibili.com/)
 await p.locator('nav a').first().click()
 await p.waitForSelector('article')
 assert.equal(await p.locator('iframe').count(),0)
 console.log('OK')
}finally{await ctx.close()}
