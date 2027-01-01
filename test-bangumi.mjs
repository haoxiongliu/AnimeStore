import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const b=await chromium.launch({channel:'msedge',headless:true,args:['--mute-audio']})
try{
 const p=await b.newPage({viewport:{width:1420,height:960}})
 p.setDefaultTimeout(12000)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('https://**/*',r=>r.fulfill({status:200,contentType:'text/html',body:'<body></body>'}))
 await p.goto('http://127.0.0.1:12772/',{waitUntil:'domcontentloaded'})
 await p.waitForSelector('#sync')
 const missing=await p.evaluate(()=>[...lib,...online].filter(g=>!tracking.bangumi[trackKey(g)]).map(g=>g.title))
 assert.deepEqual(missing,[])
 const headings=await p.locator('.follow-band h2').allInnerTexts()
 console.log('Sections:',headings)
 const current=await p.evaluate(()=>[...document.querySelectorAll('.follow-band h2')].map(h=>h.firstChild.nodeValue))
 const now=new Date()
 const q=now.getFullYear()*4+Math.floor(now.getMonth()/3)
 assert.deepEqual(current,[0,1,2].map(age=>Math.floor((q-age)/4)+'冬春夏秋'[(q-age)%4]).concat('更早'))
 const rating=p.locator('.bangumi-link')
 for(const [title,id] of [['学生会也有洞',554779],['Dreamland',559080]]){
  await p.fill('#q',title)
  await p.locator('article a').first().click()
  await p.locator('.bangumi-link[data-subject="'+id+'"] strong').filter({hasText:/\d\.\d/}).waitFor()
  assert.equal(await rating.getAttribute('href'),'https://bgm.tv/subject/'+id)
  assert.equal(await rating.getAttribute('target'),'_blank')
  console.log(title,await rating.innerText(),await rating.getAttribute('title'))
  if(id===554779){
   assert.equal(await p.locator('.eps a').count(),12)
   await p.locator('.eps a').last().click()
   await p.waitForFunction(()=>document.querySelector('video')?.readyState>=2)
   console.log('12',await p.locator('video').evaluate(v=>[v.duration,v.videoWidth]))
  }
  await p.locator('.watchtitle').screenshot({path:'previews/bangumi-'+id+'.png'})
  for(const width of [1440,1120,861,390]){
   await p.setViewportSize({width,height:930})
   assert.equal(await p.evaluate(()=>document.body.scrollWidth),width)
  }
  await p.setViewportSize({width:1420,height:960})
 }
 assert.deepEqual(errors,[])
}finally{await b.close()}
