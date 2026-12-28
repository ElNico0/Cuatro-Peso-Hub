'use strict'
const fs=require('node:fs'),path=require('node:path')
const {fork}=require('node:child_process')
const {home,profile,stamp,remote,executable,uuid,run,cloud}=require('./archivos/nube.cjs')
const {library}=require('./archivos/sala.cjs')
const names={connect:'Esperando la autorización de Microsoft…',sync:'Consultando el catálogo de OneDrive…',upload:'Subiendo la película seleccionada…'}
const issues={
 missing:'Falta rclone.exe. Instala rclone o coloca el ejecutable en la carpeta cine del bot.',
 locked:'Hay otra operación de OneDrive en curso.',
 auth:'Vuelve a conectar la cuenta de Microsoft.',
 space:'Revisa el espacio local y la cuota de OneDrive.',
 failed:'No se completó la operación. Revisa la conexión, la cuenta y el espacio de OneDrive.',
 file:'La película seleccionada ya no está disponible.',
}
function manager(root,log,refresh){
 const data={busy:false,configured:false,installed:false,message:'',free:null,total:null,items:[]}
 const catalog=cloud()
 function scan(){
  try{executable();data.installed=true}catch{data.installed=false}
  data.configured=fs.existsSync(profile)
  const map=new Map()
  if(data.configured)catalog.merge(map)
  data.items=[...map.values()].slice(-500).map(x=>({id:x.id,title:x.title,duration:x.duration}))
 }
 function action({action,id}){
  if(data.busy||!Object.hasOwn(names,action))return
  scan()
  const fail=reason=>{data.message=issues[reason]||issues.failed;log('OneDrive · '+data.message,'error')}
  if(!data.installed)return fail('missing')
  if(action!=='connect'&&!data.configured)return fail('auth')
  if(action==='upload'&&(!uuid.test(id)||!library(path.join(root,'cine','catalogo')).has(id)))return fail('file')
  data.busy=true;data.message=names[action];log(data.message)
  let child,done=false,result
  const finish=()=>{
   if(done)return
   done=true;data.busy=false
   if(!result?.success)return fail(result?.reason)
   data.free=result.free;data.total=result.total
   data.message=action==='upload'?'Película subida y verificada.':'Cuenta verificada. Catálogo actualizado.'
   scan();refresh();log('OneDrive · '+data.message)
  }
  try{
   child=fork(__filename,[action,action==='upload'?id:''],{cwd:root,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']})
   child.on('message',m=>{if(m.progress)data.message=m.progress;else result=m})
   child.once('error',finish);child.once('close',finish)
  }catch{finish()}
 }
 return {data,action,scan}
}
module.exports=manager
async function worker(){
 const [op,id]=process.argv.slice(2)
 const {sync,upload}=require('./archivos/gestionar.cjs')
 const lock=path.join(home,'gestion.lock')
 fs.mkdirSync(home,{recursive:true})
 try{fs.writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600})}catch{throw Error('locked')}
 const quota=async conf=>JSON.parse(await run(['about','Cine:','--json'],{conf}))
 try{
  if(op==='connect'){
   const tmp=fs.mkdtempSync(path.join(home,'cuenta-'))
   const conf=path.join(tmp,'onedrive.conf')
   try{
    await run(['config','create','Cine','onedrive','access_scopes','Files.ReadWrite offline_access','config_is_local','true','--no-output'],{conf,timeout:420000})
    await quota(conf)
    for(const sub of ['Videos','Indices'])await run(['mkdir',remote+'/'+sub],{conf})
    if(fs.existsSync(stamp))fs.renameSync(stamp,path.join(tmp,'old.json'))
    try{fs.renameSync(conf,profile)}catch(e){
     if(fs.existsSync(path.join(tmp,'old.json')))fs.renameSync(path.join(tmp,'old.json'),stamp)
     throw e
    }
   }finally{fs.rmSync(tmp,{recursive:true,force:true})}
  }else if(op==='upload'){
   const folder=path.join(process.cwd(),'cine','catalogo')
   if(!uuid.test(id)||!library(folder).has(id))throw Error('file')
   const files=await sync()
   if(!files.some(x=>x.id===id))await upload(id,folder)
  }else if(op!=='sync')throw Error('failed')
  await sync()
  const q=await quota(profile)
  return {success:true,free:Number.isFinite(q.free)?q.free:null,total:Number.isFinite(q.total)?q.total:null}
 }finally{fs.unlinkSync(lock)}
}
if(require.main===module&&process.send){
 console.log=(line)=>{const m=/^Subida (\d+%)/.exec(String(line));if(m&&process.connected)process.send({progress:'Subiendo · '+m[1]})}
 worker().then(out=>process.send(out),e=>{
  const reason=['locked','file'].includes(e.message)?e.message:/espacio|ENOSPC/i.test(e.message)?'space':/conectar tu cuenta|permisos/i.test(e.message)?'auth':'failed'
  process.send({success:false,reason})
 })
}
