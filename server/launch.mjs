import {spawn} from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
const here=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const url='http://127.0.0.1:12772/'
async function online(){
 try{const response=await fetch(url,{signal:AbortSignal.timeout(1500)});return response.ok&&(await response.text()).includes('AnimeStore')}catch{return false}
}
if(!await online()){
 const log=fs.openSync(path.join(here,'startup.log'),'a')
 spawn(process.execPath,['server/server.mjs'],{detached:true,cwd:here,windowsHide:true,stdio:['ignore',log,log]}).unref()
 for(let i=0;i<20;i++){await wait(250);if(await online())break}
}
if(!await online()){console.error('无法连接 AnimeStore，请查看 anime-local/startup.log');process.exit(1)}
if(!process.argv.includes('--check')){
 const edge=[process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].map(d=>path.join(d,'Microsoft/Edge/Application/msedge.exe')).find(f=>fs.existsSync(f))
 spawn(edge||'explorer.exe',[url+(process.argv.includes('--fall')?'#fall':'')],{stdio:'ignore',detached:true}).unref()
}
