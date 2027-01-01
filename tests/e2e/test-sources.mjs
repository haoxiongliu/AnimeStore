import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
try{
 const p=await b.newPage({viewport:{width:1450,height:925}})
 const errors=[]
 p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
 p.setDefaultTimeout(10000)
 await p.goto('http://127.0.0.1:12772/',{waitUntil:'domcontentloaded'})
 await p.locator('#sync').waitFor()
 const groups=await p.evaluate(()=>online.filter(g=>g.authors).map(g=>[g.title,g.files.length,g.files.map(f=>f.num),g.files.every(f=>f.group===(g.authors[f.bvid]||'KAYGEZ')&&Boolean(tracking.published[f.bvid]))]))
 assert.ok(groups.length>=8&&groups.every(g=>g[3]))
 console.log(groups.map(([name,n])=>[name,n]))
 await p.fill('#q','萤火虫的出嫁')
 const item=p.locator('article').filter({hasText:'萤火虫的出嫁'})
 await item.locator('a').click()
 const entries=p.locator('.eps a')
 await entries.first().waitFor()
 console.log(await entries.allInnerTexts())
 assert.equal(await entries.count(),3)
 for(let i=0;i<3;i++){
  if(i)await p.locator('.controls .next').click()
  const frame=p.frameLocator('iframe')
  await frame.locator('video').first().waitFor({state:'attached'})
  await p.waitForTimeout(1450)
  console.log(await p.locator('iframe').getAttribute('src'),await frame.locator('video').first().evaluate(v=>[v.duration,v.currentTime]),await p.locator('.controls strong').innerText())
  assert.equal(await p.locator('[data-cinema=basic]').getAttribute('aria-pressed'),String(i!==1))
 }
 await p.locator('.watchtitle a.icon').click()
 await p.fill('#q','')
 await p.locator('[data-shelf=new]').click()
 const kv=p.locator('.gap-card [data-kv]')
 await kv.first().scrollIntoViewIfNeeded()
 await p.waitForTimeout(2000)
 console.log('KV',await kv.count(),'loaded',await kv.locator('img').evaluateAll(els=>els.filter(el=>el.naturalWidth).length),'errors',await kv.locator('img').evaluateAll(els=>els.filter(el=>el.complete&&!el.naturalWidth).map(el=>el.src)))
 await p.screenshot({path:'previews/new-kv.jpg',quality:78})
 assert.ok(await kv.locator('img').first().evaluate(el=>el.naturalWidth>0))
 assert.deepEqual(errors,[])
}finally{await b.close()}
