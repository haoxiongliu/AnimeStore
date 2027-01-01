import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const br=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
try{
 const p=await br.newPage({viewport:{width:1440,height:980}})
 p.setDefaultTimeout(6000)
 const issues=[]
 p.on('pageerror',err=>issues.push(err.message))
 await p.goto('http://127.0.0.1:12772/',{waitUntil:'domcontentloaded'})
 const season=p.locator('[data-season="2026-10"]'), missing=p.locator('.gap-card')
 await p.locator('[data-shelf=new]').click()
 await season.waitFor()
 assert.equal(await p.locator('nav a[href="#fall"]').count(),0)
 assert.equal(await p.locator('#sort').inputValue(),'updates')
 const audit=await p.evaluate(()=>Array.from(document.querySelectorAll('.season'),s=>{
  const titles=[...s.querySelectorAll('article a')].map(a=>{const t=a.title.split(' · ').at(-1);return Date.parse(t)||0})
  return [s.dataset.season,titles.length,titles.filter(Boolean).length,titles.every((t,i)=>i===0||t<=titles[i-1])]
 }))
 console.log(audit.filter(x=>x[0].startsWith('2026')),audit.reduce((n,s)=>n+s[2],0))
 assert.ok(audit.every(row=>row[3]))
 const expected=await p.evaluate(()=>gaps.filter(g=>g.season==='2026-10'&&category(g)==='new').length)
 assert.ok(expected<41)
 assert.equal(await missing.count(),expected)
 assert.equal(await season.locator('article').count(),100)
 assert.equal(await season.locator('.gap-card').count(),expected)
 assert.equal(await season.locator('article').filter({hasText:'学生会也有洞'}).count(),1)
 assert.equal(await season.locator('.gap-card').filter({hasText:'学生会也有洞'}).count(),0)
 assert.equal(await season.locator('.gap-card').filter({hasText:'药屋少女'}).count(),0)
 console.log('top',await season.locator('article h3').evaluateAll(els=>els.slice(0,5).map(el=>el.textContent)))
 await p.waitForTimeout(1400)
 await p.screenshot({path:'previews/airings.jpg',clip:{x:35,y:400,width:1360,height:560}})
 await p.fill('#q','ホタルの嫁入り')
 assert.equal(await p.locator('article').count(),1)
 assert.equal(await p.locator('#hero').count(),0)
 await p.fill('#q','')
 await p.selectOption('#sort','name')
 await p.reload({waitUntil:'domcontentloaded'})
 await p.locator('[data-shelf=new]').click()
 assert.equal(await p.locator('#sort').inputValue(),'name')
 await p.selectOption('#sort','updates')
 for(const width of [1024,850,390]){
  await p.setViewportSize({width,height:900})
  await p.waitForTimeout(310)
  assert.equal(await p.evaluate(()=>document.body.scrollWidth),width)
 }
 assert.deepEqual(issues,[])
 console.log('All OK')
}finally{await br.close()}

