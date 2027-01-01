import {chromium} from 'playwright'
import assert from 'node:assert/strict'
import {arrivals,singleUploads} from './subscriptions.mjs'
const g={title:'示例',season:'2026-10',parts:[['A',1,12,12]]}
const posts=new Map([['A',{pages:[{id:12}],pubtime:22}]])
const ledger=arrivals([], [g],posts,{},30000)
posts.get('A').pubtime=35
arrivals([], [g],posts,ledger,40000)
assert.equal(ledger['2026-10|示例|12'][0],22000)
const paired={...g,links:[['『示例』第12话','B'],['『示例』全12话 周更','A']]}
const uploads=new Map([['A',{pubtime:1,pages:[{id:12},{id:13}]}],['B',{pubtime:22,pages:[{duration:1440}]}]])
const singles=singleUploads([paired],uploads,40000)
const epKey='2026-10|示例|12'
assert.deepEqual(singles[epKey],[22000,'B'])
assert.deepEqual(arrivals([], [g],uploads,{[epKey]:[1000,'投稿记录估算']},40000,singles)[epKey],[22000,'B 站单集投稿时间'])
assert.equal(arrivals([], [g],uploads,{[epKey]:[20000,'首次检测到新分 P']},40000,singles)[epKey][0],20000)
assert.deepEqual(singleUploads([paired],uploads,20000),{})
const browser=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
try{
 const p=await browser.newPage({viewport:{width:1440,height:960}})
 p.setDefaultTimeout(5000)
 const errors=[]
 p.on('pageerror',err=>{console.log(err.message);errors.push(err.message)})
 const base='http://127.0.0.1:12772'
 const state=await (await p.request.get(base+'/tracking')).json()
 state.decisions={}
 await p.route('**/sync',r=>r.fulfill({json:{added:0,errors:[]}}))
 await p.route('**/tracking',async route=>{
  if(route.request().method()==='POST'){
   const {id,status}=route.request().postDataJSON()
   state.decisions[id]=status
   return route.fulfill({json:state.decisions})
  }
  return route.fulfill({json:state})
 })
 await p.goto(base,{waitUntil:'domcontentloaded'})
 await p.waitForSelector('#sync')
 const cards=p.locator('article')
 console.log(await cards.count(),await p.locator('#track-state').innerText(),await cards.locator('h3').evaluateAll(els=>els.slice(0,6).map(x=>x.innerText)))
 assert.equal(await cards.count(),state.automatic.length)
 assert.equal(await p.locator('[data-season]').count(),0)
 assert.equal(await p.locator('[data-source]').count(),0)
 const bands=await p.evaluate(()=>{
  const groups=shelfGroups().concat(gaps).filter(g=>stateOf(g)==='following')
  prepareUpdates(groups)
  return [...document.querySelectorAll('[data-band]')].map(section=>{
   const cards=[...section.querySelectorAll('article')].map(el=>groups.find(g=>trackKey(g)===el.querySelector('[data-key]').dataset.key))
   return [section.dataset.band,cards.length,cards.every((g,i)=>i===0||byUpdate(cards[i-1],g)<=0),[...new Set(cards.map(g=>g.season))]]
  })
 })
 console.log('Cohorts',bands)
 assert.ok(bands.every(b=>b[2]))
 assert.deepEqual(await p.evaluate(()=>['2026-04','2026-07','2026-10','2027-01'].map(x=>quarterIndex('2027-01')-quarterIndex(x))),[3,2,1,0])
 const item=cards.filter({hasText:'学生会也有洞'})
 await item.hover()
 await p.waitForTimeout(550)
 await p.screenshot({path:'previews/tracker.jpg',quality:82})
 for(const status of ['paused','dropped','done']){
  await item.hover()
  await item.locator('[data-status='+status+']').click()
  await item.waitFor({state:'detached'})
  await p.reload({waitUntil:'domcontentloaded'})
  await p.waitForSelector('#sync')
  assert.equal(await item.count(),0)
  await p.selectOption('#track-state',status)
  await item.hover()
  await item.locator('[data-status=following]').click()
  await item.waitFor({state:'detached'})
  await p.selectOption('#track-state','following')
  await item.waitFor()
 }
 await p.locator('[data-shelf=cn]').click()
 console.log('cn',await cards.locator('h3').allTextContents())
 await cards.first().hover()
 await cards.first().locator('[data-status=following]').click()
 await p.waitForSelector('article [data-status=dropped]',{state:'attached'})
 await p.locator('[data-shelf=following]').click()
 await p.locator('article').filter({hasText:'百妖谱'}).waitFor()
 for(const width of [1024,851,790,390]){
  await p.setViewportSize({width,height:850})
  assert.equal(await p.evaluate(()=>document.body.scrollWidth),width)
 }
 await p.screenshot({path:'previews/tracker-mobile.jpg'})
 await p.locator('#sync').click()
 await p.waitForSelector('#sync:not(:disabled)',{timeout:60000})
 console.log(await p.locator('#toast').textContent())
 assert.deepEqual(errors,[])
}finally{await browser.close()}
