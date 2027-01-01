import http from 'node:http';
import {shows,tracking,change} from './subscriptions.mjs'
import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'), root=path.resolve(base,'../anime');
const run=promisify(execFile), port=Number(process.env.ANIMESTORE_PORT)||12772, step=6;
const ff=path.join(base,'bin','ffmpeg.exe'), probe=path.join(base,'bin','ffprobe.exe');
const idFor=s=>createHash('sha256').update(s).digest('hex').slice(0,20);
const art=path.join(base,'covers');
fs.mkdirSync(art,{recursive:true});
const images={'学生会也有洞！':[330,22],'超时空辉夜姬！':[344],'幼女战记 Ⅱ':[218],'缎带英雄':[725],
'烟瘾猫':[41],'手握多张王牌的维多利亚':[725],'上伊那牡丹，醉姿如百合':[125],'名侦探光之美少女！':[125],
'BanG Dream！梦想妄想世界':[218],'GROW UP SHOW ～向日葵马戏团～':[218],'大小姐才不会玩格斗游戏':[911]};
const py=process.platform==='win32'?'python.exe':'python3';
let files=new Map(), catalog=[];
const video=/\.(mp4|mkv|mov|webm|avi|m4v|ts|flv|m2ts|wmv)$/i;
const natural=new Intl.Collator('zh-CN',{numeric:true});
function scan(){
 const list=new Map(), groups=new Map();
 if(!fs.existsSync(root)){files=list;catalog=[];return}
 function visit(dir){
  const entries=fs.readdirSync(dir,{withFileTypes:true}).filter(e=>!e.isSymbolicLink()&&!e.name.startsWith('.'));
  for(const entry of entries){
   const name=entry.name, full=path.join(dir,name);
   if(entry.isDirectory()){visit(full);continue}
   if(!entry.isFile()||!video.test(name))continue;
   const rel=path.relative(root,full), stat=fs.statSync(full);
   const stem=path.parse(name).name;
   const num=stem.match(/(?:\s-\s*|第\s*|\[|^|S\d{1,2}E|EP?)(\d{1,3})(?:v\d+)?(?=\s|\]|話|话|集|$|\.)/i)?.[1];
   const title=dir!==root?rel.split(path.sep)[0]:stem.replace(/^(\[[^\]]+\]\s*)+/,'').replace(/\s+-\s*\d+.*$/,'').replace(/\s*\[.*$/,'').trim()||stem;
   const id=idFor(rel), stamp=idFor(rel+stat.size+stat.mtimeMs);
   const subs=entries.filter(e=>e.isFile()&&/\.(ass|srt|ssa|vtt)$/i.test(e.name)&&
    (e.name.toLowerCase().startsWith(stem.toLowerCase())||entries.filter(x=>video.test(x.name)).length===1)).map(e=>path.join(dir,e.name));
   const file={id,name,num:num?+num:null,rel,group:name.match(/^\[([^\]]+)\]/)?.[1]||name.match(/-([\w]+)\.mkv$/)?.[1]||'',date:stat.mtimeMs,stamp};
   if(!groups.has(title))groups.set(title,{id:idFor(title),title,files:[],date:0});
   let g=groups.get(title);g.files.push(file);g.date=Math.max(g.date,file.date);
   list.set(id,{...file,full,subs,title});
  }
 }
 visit(root);
 catalog=[...groups.values()].sort((a,b)=>b.date-a.date);
 for(const g of catalog){
  g.files.sort((a,b)=>(a.num??0)-(b.num??0)||natural.compare(a.name,b.name));
  const first=g.files[0],hero=g.title==='学生会也有洞！'?g.files.find(f=>f.num===2)||first:first;
  g.cover='/cover/'+first.id+'/'+first.stamp;
  g.hero='/hero/'+hero.id+'/'+hero.stamp;
 }
 files=list;
}
scan();
const pending=new Map(),cache=new Map();let used=0;
function once(key,make,save=false){
 if(cache.has(key))return Promise.resolve(cache.get(key));
 if(!pending.has(key))pending.set(key,Promise.resolve().then(make).then(value=>{
  if(save){
   cache.set(key,value); used+=value.length;
   while(used>96*1024*1024){const old=cache.keys().next().value;used-=cache.get(old).length;cache.delete(old)}
  }return value;
 }).finally(()=>pending.delete(key)));
 return pending.get(key);
}
const jobs=[];let count=0;
async function limited(work){
 if(count>=3)await new Promise(resolve=>jobs.push(resolve));else count++;
 try{return await work()}finally{if(jobs.length)jobs.shift()();else count--}
}
function convert(args){return limited(async()=>(await run(ff,['-nostdin','-v','error','-threads','4',...args],{windowsHide:true,encoding:'buffer',maxBuffer:48*1024*1024,timeout:50000})).stdout)}
const tags={'jpn':'日语','eng':'英语','chi':'中文','zho':'中文','chs':'简体中文','cht':'繁體中文','zh':'中文','ja':'日语'};
const label=s=>s.tags?.title||tags[s.tags?.language]||s.tags?.language||'未标注';
const info=new Map();
async function describe(f){
 const key=f.stamp+f.subs.join('|');
 if(info.has(key))return info.get(key);
 return once(key,async()=>{
  const {stdout}=await run(probe,['-v','error','-show_entries','stream=index,codec_type,codec_name,width,height,pix_fmt:stream_tags=language,title:format=duration','-of','json',f.full],{windowsHide:true,timeout:15000});
  const {streams,format}=JSON.parse(stdout),v=streams.find(s=>s.codec_type==='video');
  if(!v||!(+format.duration>0))throw Error('读取视频失败');
  const audio=streams.filter(s=>s.codec_type==='audio').map(s=>({index:s.index,label:label(s),lang:s.tags?.language}));
  const subs=streams.filter(s=>['ass','ssa','subrip','webvtt','mov_text'].includes(s.codec_name)).map(s=>({label:label(s),index:s.index}));
  f.subs.forEach((item,i)=>subs.push({ext:i,label:'外挂 · '+(tags[path.parse(item).name.split('.').pop().toLowerCase()]||path.basename(item))}));
  const direct=/\.(mp4|m4v)$/i.test(f.name)&&v.codec_name==='h264'&&['yuv420p','yuvj420p'].includes(v.pix_fmt)&&audio.length<=1&&streams.filter(s=>s.codec_type==='audio').every(s=>s.codec_name==='aac');
  const data={duration:+format.duration,codec:v.codec_name.toUpperCase(),height:v.height,direct,subs,audio};
  info.set(key,data);return data;
 });
}
async function cover(f,hero){
 const times=images[f.title]||[168], t=times[+hero]??times[0];
 const file=path.join(art,f.stamp+'-'+t+(hero?'b':'s')+'.jpg');
 if(!fs.existsSync(file))await once(file,async()=>{
  const d=await describe(f);
  let img=await convert(['-ss',String(Math.min(t,d.duration*.46)),'-i',f.full,'-frames:v','1','-vf','scale='+(hero?1440:720)+':-2','-q:v','3','-f','mjpeg','pipe:1']);
  if(!img.length)throw Error('空缩略图');
  fs.writeFileSync(file,img);
 });
 return fs.readFileSync(file);
}
function playlist(duration,a){
 const lines=['#EXTM3U','#EXT-X-VERSION:3','#EXT-X-TARGETDURATION:'+step,'#EXT-X-MEDIA-SEQUENCE:0','#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-INDEPENDENT-SEGMENTS'];
 for(let n=0;n*step<duration;n++){
  lines.push('#EXTINF:'+Math.min(step,duration-n*step).toFixed(3)+',',a+'-'+n+'.ts');
 }
 return lines.concat('#EXT-X-ENDLIST','').join('\n');
}
let gpu=true;
function segment(f,a,n){
 const key=f.stamp+'-'+a+'-'+n;
 return once(key,async()=>{
  const t=String(n*step);
  const encode=hw=>convert(['-ss',t,'-i',f.full,'-t',String(step),'-map','0:v:0','-map','0:a:'+a+'?','-sn','-dn',
   '-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p',
   ...(hw?['-c:v','h264_nvenc','-preset','p3','-cq','19','-b:v','0']:['-c:v','libx264','-threads','6','-preset','veryfast','-crf','19']),
   '-bf','0','-g','72','-c:a','aac','-ac','2','-ar','48000','-b:a','192k','-output_ts_offset',t,'-muxdelay','0','-f','mpegts','pipe:1']);
  if(gpu)try{return await encode(true)}catch(err){if(/nvenc|cuda/i.test(String(err.stderr)))gpu=false}
  return encode(false);
 },true);
}
const assets={'/':['public/index.html','text/html; charset=utf-8'],'/app.js':['public/app.js','application/javascript'],'/style.css':['public/style.css','text/css'],'/logo.svg':['public/logo.svg','image/svg+xml'],'/hls.js':['node_modules/hls.js/dist/hls.min.js','application/javascript']};
let nextTvUpdate=0
function refreshTv(){
 if(Date.now()<nextTvUpdate)return
 nextTvUpdate=Date.now()+12*3600000
 execFile(py,['-X','utf8','scripts/tv_schedule.py'],{cwd:base,windowsHide:true,timeout:150000},err=>{
  if(err)console.error('日本电视时间表更新失败，继续使用本地缓存。')
 })
}
const ratingCache=path.join(base,'research','bangumi-cards.json')
const scores=new Map(Object.entries(fs.existsSync(ratingCache)?JSON.parse(fs.readFileSync(ratingCache,'utf8')):{}).map(([k,v])=>[Number(k),v]))
const ratingRequests=new Map()
let saveRatings
function rememberRatings(){
 clearTimeout(saveRatings)
 saveRatings=setTimeout(()=>{
  try{
   fs.mkdirSync(path.dirname(ratingCache),{recursive:true})
   fs.writeFileSync(ratingCache+'.tmp',JSON.stringify(Object.fromEntries(scores)))
   fs.renameSync(ratingCache+'.tmp',ratingCache)
  }catch{console.warn('Bangumi 评分缓存写入失败')}
 },1200)
}
const COVER_TTL=7*24*3600*1000
async function rating(id,card=false){
 const cached=scores.get(id)
 const ttl=card?(cached?.image?COVER_TTL:900000):60000
 if(cached&&Date.now()-cached.at<ttl)return cached
 if(ratingRequests.has(id))return ratingRequests.get(id)
 const request=fetch('https://api.bgm.tv/v0/subjects/'+id,{
  headers:{'User-Agent':'AnimeStore/1.0 (personal desktop media library)'},
  signal:AbortSignal.timeout(6500),redirect:'error'
 }).then(async response=>{
  if(!response.ok)throw Error('Rating unavailable')
  const data=await response.json()
  if(data.id!==id||data.type!==2||!data.rating)throw Error('Unknown subject')
  const {total,score}=data.rating
  if(!Number.isInteger(total)||!Number.isFinite(score))throw Error('Invalid rating')
  const image=data.images?.common||data.images?.large||''
  const result={score,total,at:Date.now(),image:/^https:\/\/lain\.bgm\.tv\//.test(image)?image:cached?.image||''}
  scores.set(id,result)
  rememberRatings()
  return result
 }).catch(()=>cached?{...cached,stale:true}:{unavailable:true}).finally(()=>ratingRequests.delete(id))
 ratingRequests.set(id,request)
 return request
}
http.createServer(async(req,res)=>{
 const host='127.0.0.1:'+port;
 const send=(body,mime='application/json; charset=utf-8',status=200,cache='no-store')=>{
  if(res.destroyed)return;
  res.writeHead(status,{'Content-Type':mime,'Cache-Control':cache,'Content-Length':Buffer.byteLength(body)});res.end(body)
 };
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
 if(req.headers.host!==host||!['GET','HEAD','POST'].includes(req.method)||(req.method==='POST'&&req.headers.origin!=='http://'+host)||(req.headers.origin&&req.headers.origin!=='http://'+host)||req.headers['sec-fetch-site']==='cross-site'&&req.headers['sec-fetch-mode']!=='navigate')return send('拒绝访问','text/plain',403);
 try{
  const u=new URL(req.url,'http://'+host), p=u.pathname;
  if(req.method==='POST'){
   if(p==='/sync')scan()
   return await change(req,p,send,catalog)
  }
  if(p==='/refresh-status'){
   const status=path.join(base,'research','refresh-status.json')
   return send(fs.existsSync(status)?fs.readFileSync(status):'null')
  }
  if(p==='/tracking'){scan();return send(JSON.stringify({...tracking(catalog),cards:Object.fromEntries(scores)}))}
  if(/^\/rating\/\d{1,8}$/.test(p)){
   const sid=Number(p.split('/')[2])
   const indexPath=path.join(base,'research','bangumi-index.json')
   if(!fs.existsSync(indexPath))return send('{}','application/json',404)
   const index=JSON.parse(fs.readFileSync(indexPath,'utf8'))
   if(!Object.values(index).flat().includes(sid))return send('{}','application/json',404)
   return send(JSON.stringify(await rating(sid,u.searchParams.get('card')==='1')))
  }
  if(p==='/fall.json'){const fp=path.join(base,'public','fall.json');return send(fs.existsSync(fp)?fs.readFileSync(fp):'[]')}
  if(p==='/airings.json'){
   refreshTv()
   const fp=path.join(base,'public','airings.json')
   return send(fs.existsSync(fp)?fs.readFileSync(fp):'[]')
  }
  if(p==='/kaygez.json')return send(JSON.stringify(shows()));
  if(p==='/shelf.js')return send(fs.readFileSync(path.join(base,'public','shelf.js')),'application/javascript; charset=utf-8');
  const asset=Object.hasOwn(assets,p)&&assets[p];
  if(asset){
   const fp=path.join(base,asset[0])
   if(p==='/hls.js'&&!fs.existsSync(fp))return send('','application/javascript')
   return send(fs.readFileSync(fp),asset[1]);
  }
  if(p==='/library'){scan();return send(JSON.stringify(catalog))}
  const [,mode,id,arg]=p.split('/'), f=files.get(id);
  const missing=()=>send('未找到','text/plain',404);
  if(!f||fs.realpathSync(f.full)!==f.full)return missing();
  if(mode==='cover'||mode==='hero')return send(await cover(f,mode==='hero'),'image/jpeg',200,'private,max-age=86400');
  if(mode==='file'){
   const size=fs.statSync(f.full).size,range=req.headers.range;
   let start=0,end=size-1;
   if(range){
    const m=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(m){start=m[1]?+m[1]:Math.max(0,size-Number(m[2]));if(m[1]&&m[2])end=Math.min(end,+m[2])}
    if(!m||start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});return res.end()}
    res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size)
   }
   res.writeHead(range?206:200,{'Accept-Ranges':'bytes','Content-Length':end-start+1,'Content-Type':'video/mp4'});
   if(req.method==='HEAD')return res.end();
   const s=fs.createReadStream(f.full,{start,end});res.on('close',()=>s.destroy());s.on('error',()=>res.destroy());return s.pipe(res)
  }
  const d=await describe(f);
  if(mode==='info')return send(JSON.stringify(d));
  if(mode==='sub'){
   const s=d.subs[Number(arg)];if(!s)return missing();
   const sub=s.ext==null?f.full:f.subs[s.ext];if(fs.realpathSync(sub)!==sub)return missing();
   const data=await once(f.stamp+'sub'+arg+fs.statSync(sub).mtimeMs,()=>convert(['-i',sub,'-map','0:'+(s.index??0),'-c:s','webvtt','-f','webvtt','pipe:1']),true);
   return send(data,'text/vtt; charset=utf-8');
  }
  if(mode==='stream'){
   const m=/^(\d+)(?:\.m3u8|-(\d+)\.ts)$/.exec(arg);
   if(!m||+m[1]>=Math.max(1,d.audio.length))return missing();
   if(!m[2])return send(playlist(d.duration,+m[1]),'application/vnd.apple.mpegurl');
   if(+m[2]*step>=d.duration)return missing();
   return send(await segment(f,+m[1],+m[2]),'video/mp2t');
  }
  missing();
 }catch(err){console.error(new Date(),String(err.message).slice(-500));if(!res.headersSent)send('读取媒体失败','text/plain',500)}
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port));

