import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
const run=promisify(execFile)
const py=process.platform==='win32'?'python.exe':'python3'
const file=name=>fileURLToPath(new URL('../'+name,import.meta.url))
const read=(name,def)=>fs.existsSync(file(name))?JSON.parse(fs.readFileSync(file(name),'utf8')):def
function write(name,data){
 const target=file(name)
 fs.mkdirSync(path.dirname(target),{recursive:true})
 fs.writeFileSync(target+'.tmp',JSON.stringify(data))
 fs.renameSync(target+'.tmp',target)
}
const FORBIDDEN_KEYS=new Set(['__proto__','constructor','prototype'])
const validShow=s=>typeof s==='string'&&/^[^|\n]{1,32}\|.{1,350}$/u.test(s)&&!FORBIDDEN_KEYS.has(s)
const validEp=s=>typeof s==='string'&&/^(?:\d{1,4}(?::[上下])?|sp(?::\d{1,4})?|main|p\d{1,4})$/.test(s)&&!FORBIDDEN_KEYS.has(s)
export function mergeProgress(store,raw){
 if(!raw||typeof raw!=='object')return false
 const {show,ep}=raw
 if(!validShow(show)||!validEp(ep))return false
 const at=Number.isFinite(raw.at)&&raw.at>0?Math.floor(raw.at):Date.now()
 const rawPos=Number.isFinite(raw.pos)&&raw.pos>=0?raw.pos:0
 const rawDur=Number.isFinite(raw.dur)&&raw.dur>=0?raw.dur:0
 const num=Number.isInteger(raw.num)?raw.num:/^\d+/.test(ep)?Number(ep.split(':')[0]):null
 const opened=Boolean(raw.opened)
 const source=raw.source==='bili'||raw.source==='local'?raw.source:''
 const ref=typeof raw.ref==='string'&&raw.ref.length<=160?raw.ref:''
 const bucket=store[show]??={episodes:{},last:null,updatedAt:0}
 const prev=bucket.episodes[ep]
 let pos=rawPos,dur=rawDur,stamp=at
 if(prev){
  if(stamp<prev.at){
   if(!(prev.dur>0)&&dur>0){stamp=prev.at}
   else return false
  }else if(prev.dur>0&&!(dur>0)){
   pos=prev.pos;dur=prev.dur
  }
 }
 if(dur>0)pos=Math.min(pos,dur)
 pos=Math.round(pos*100)/100
 dur=Math.round(dur*100)/100
 const done=Boolean(dur>0&&pos/dur*100>97)
 const next={num,pos,dur,at:stamp,done}
 if(opened||prev?.opened)next.opened=true
 if(source||prev?.source)next.source=source||prev.source
 if(ref||prev?.ref)next.ref=ref||prev.ref
 if(prev&&JSON.stringify(prev)===JSON.stringify(next))return false
 bucket.episodes[ep]=next
 let lastEp=null,lastAt=-1,lastNum=-1
 for(const [k,v] of Object.entries(bucket.episodes)){
  const vat=v.at||0,vnum=v.num||0
  if(vat>lastAt||(vat===lastAt&&vnum>=lastNum)){lastAt=vat;lastNum=vnum;lastEp=k}
 }
 bucket.last=lastEp
 bucket.updatedAt=lastAt>0?lastAt:0
 return true
}
function loadProgress(){
 const existing=read('watch-progress.json',null)
 if(existing&&typeof existing==='object')return existing
 const seeded={}
 let changed=false
 for(const event of read('watch-archive.json',[])){
  const p=event?.progress
  if(!p||!validShow(event.id))continue
  const ep=Number.isInteger(p.num)?String(p.num):'main'
  if(mergeProgress(seeded,{show:event.id,ep,num:p.num,pos:p.pos,dur:p.dur,at:p.at||event.at||Date.now(),ref:p.file}))changed=true
 }
 if(changed)write('watch-progress.json',seeded)
 return seeded
}
const original=new Map(read('research/uploads.json',[]).map(x=>[x.bv_id,x]))
const key=g=>g.season+'|'+g.title
function archive(id,status,progress,at=Date.now()){
 const events=read('watch-archive.json',[])
 if(events.findLast(e=>e.id===id)?.status===status)return
 if(status==='following'&&!events.some(e=>e.id===id))return
 const event={id,status,at}
 if(status!=='following'&&typeof progress?.file==='string'&&/^[a-zA-Z0-9_-]{1,120}$/.test(progress.file)){
  const {file,num,pos,dur,at:watched}=progress
  if([pos,dur,watched].every(x=>Number.isFinite(x)&&x>=0)){
   event.progress={file,num:Number.isInteger(num)?num:null,pos,dur,at:watched}
  }
 }
 events.push(event)
 write('watch-archive.json',events)
}
for(const [id,status] of Object.entries(read('subscriptions.json',{})))archive(id,status,null,0)

function snapshotLocal(local){
 const canon=s=>s.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase()
 const titles=new Set([...shows(),...read('research/tracking-feed.json',{rows:[]}).rows].map(key))
 const episodes={}
 for(const g of local){
  const matches=[...titles].filter(k=>canon(k.slice(k.indexOf('|')+1))===canon(g.title))
  if(matches.length===1)episodes[matches[0]]=g.files.map(f=>f.num).filter(n=>n>0)
 }
 write('research/local-episodes.json',{at:Math.floor(Date.now()/1000),episodes})
}
export function shows(){
 const groups=new Map(read('public/kaygez.json',[]).map(g=>[key(g),g]))
 for(const [id,g] of Object.entries(read('research/link-delta.json',{})))groups.set(id,g)
 return [...groups.values()]
}
// A playable P and the dated standalone upload for the same episode can have
// different BV IDs. Use the catalog's explicit show links, never P position.
export function singleUploads(rows,posts,now){
 const singles={}
 for(const row of rows){
  for(const [caption,bv] of row.links||[]){
   const post=posts.get(bv)
   const hit=caption.match(/第\s*(\d+)\s*[话集]\s*$/)
   if(!hit||post?.pages?.length!==1||post.pages[0].duration<150)continue
   const time=post.pubtime*1000
   if(!(time>0&&time<=now))continue
   const id=key(row)+'|'+Number(hit[1])
   if(!singles[id]||time<singles[id][0])singles[id]=[time,bv]
  }
 }
 return singles
}
export function arrivals(local,online,posts,ledger,now,singles={}){
 const current={}
 function offer(group,ep,t,source){
  if(!t||t>now)return
  const id=group+'|'+(ep??'main')
  if(!current[id]||current[id][0]>t)current[id]=[Math.floor(t),source]
 }
 for(const g of local)for(const f of g.files)offer('local|'+g.title,f.num,f.date,'本地文件时间')
 for(const g of online){
  const highest=Math.max(...g.parts.map(p=>p[3]??0))
  for(const [bv,p,cid,num] of g.parts){
   if((num??0)!==highest)continue
   const x=posts.get(bv)
   const single=singles[key(g)+'|'+num]
   if(single&&x?.pages.length>1){
    offer(key(g),num,single[0],'B 站单集投稿时间')
    continue
   }
   const posting=g.posts?.[bv]
   if(!x&&posting){
    const seen=g.seen?.[num]||posting[0]
    offer(key(g),num,seen,seen!==posting[0]?'首次检测到新分 P':posting[1]>1?'B 站多 P 投稿时间':'B 站投稿时间')
    continue
   }
   const last=x?.pages.at(-1)
   const multi=x?.pages.length>1
   const unknown=!x||multi&&last.id!==cid
   let t=unknown?g.date:x.pubtime*1000
   let source=unknown?'投稿记录估算':multi?'合集更新时间估算':'B 站投稿时间'
   const previous=ledger[key(g)+'|'+(highest-1)]
   if(previous&&t<=previous[0]&&multi){t=now;source='首次检测到新分 P'}
   offer(key(g),num,t,source)
  }
 }
 for(const [id,value] of Object.entries(current)){
  const old=ledger[id]
  if(!old||value[1]==='B 站单集投稿时间'&&old[1].endsWith('估算'))ledger[id]=value
 }
 return ledger
}
export function tracking(local){
 const posts=new Map(original)
 for(const x of Object.values(read('research/recent-posts.json',{})))posts.set(x.bv_id,x)
 const first=read('research/first-seen.json',{})
 const before=JSON.stringify(first)
 const online=shows()
 const feed=read('research/tracking-feed.json',{quarter:'',rows:[],automatic:[]})
 const now=Date.now()
 const singles=singleUploads(feed.rows,posts,now)
 arrivals(local,online,posts,first,now,singles)
 if(JSON.stringify(first)!==before)write('research/first-seen.json',first)
 const published=Object.fromEntries([...posts].map(([bv,x])=>[bv,[x.pubtime*1000,x.pages.length]]))
 for(const g of online)for(const [bv,info] of Object.entries(g.posts||{}))published[bv]??=info
 const archived={}
 for(const event of read('watch-archive.json',[]))if(event.status!=='following')archived[event.id]=event
 return {...feed,first,published,singles,decisions:read('subscriptions.json',{}),archived,
  progress:loadProgress(),
  completed:read('research/completed.json',{}),
  health:read('research/link-health.json',{}),
  bangumi:read('research/bangumi-index.json',{}),
  report:read('research/refresh-status.json',null),busy:!!job}
}
let job
async function update(){
 const last=read('research/refresh-status.json',null)
 if(last&&!last.errors.length&&Date.now()-last.at<60000)return {...last,cached:true}
 await run(py,['-X','utf8','scripts/refresh.py'],{cwd:file('.'),windowsHide:true,timeout:265000,encoding:'utf8'}).catch(err=>{
  const report=read('research/refresh-status.json',null)
  if(!report||report.at===last?.at)throw err
 })
 return read('research/refresh-status.json')
}
export async function change(req,p,send,local){
 const reject=()=>send('参数无效','text/plain',400)
 const ct=String(req.headers['content-type']||'').split(';')[0].trim().toLowerCase()
 const maxBytes=p==='/progress'?512*1024:2048
 if(ct!=='application/json'||(req.headers['content-length']!==undefined&&!(Number(req.headers['content-length'])<=maxBytes)))return reject()
 if(p==='/sync'){
  if(!job)snapshotLocal(local)
  job??=update().finally(()=>{job=null})
  return send(JSON.stringify(await job))
 }
 if(p!=='/tracking'&&p!=='/progress')return reject()
 let body='',bytes=0
 req.setEncoding('utf8')
 for await(const chunk of req){
  bytes+=Buffer.byteLength(chunk)
  if(bytes>maxBytes)return reject()
  body+=chunk
 }
 let data
 try{data=JSON.parse(body)}catch{return reject()}
 if(p==='/progress'){
  const items=Array.isArray(data?.entries)?data.entries.slice(0,2000):[data]
  const store=loadProgress()
  let updated=0
  for(const item of items)if(mergeProgress(store,item))updated++
  if(updated)write('watch-progress.json',store)
  return send(JSON.stringify({ok:true,updated}))
 }
 if(typeof data?.id!=='string'||!/^[^|\n]{1,32}\|.{1,350}$/u.test(data.id)||!['following','paused','dropped','done'].includes(data.status))return reject()
 const decisions=read('subscriptions.json',{})
 archive(data.id,data.status,data.progress)
 decisions[data.id]=data.status
 write('subscriptions.json',decisions)
 return send(JSON.stringify(decisions))
}

