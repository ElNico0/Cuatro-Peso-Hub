'use strict'
const path=require('node:path'),fs=require('node:fs'),{execFile}=require('node:child_process')
const {normalize}=require('./controles.cjs')
const {prepare}=require('../../cinema/preparar.cjs')
const {library}=require('./archivos/sala.cjs')
function monitor(root,getChild,changed){
 const settings=path.join(root,'.cp-panel.json')
 let prefs={},abort,updater,lastScan=-Infinity,seq=0,closed=false
 try{prefs=JSON.parse(fs.readFileSync(settings,'utf8'))||{}}catch{}
 const data={config:normalize(prefs.config),stats:null,logs:[],job:null,catalog:[],yt:prefs.updated?'Última revisión · '+new Date(prefs.updated).toLocaleDateString('es-CL'):'Sin revisar',updating:false}
 function log(message,level='info'){
  if(closed)return
  data.logs.push({id:++seq,at:Date.now(),message,level})
  if(data.logs.length>90)data.logs.shift()
  changed()
 }
 const error=m=>log(m,'error')
 function save(){
  try{fs.writeFileSync(settings,JSON.stringify({updated:prefs.updated,config:data.config}),{mode:0o600});return true}
  catch{error('No se pudo guardar la configuración del bot.');return false}
 }
 function send(m){
  const child=getChild()
  if(child?.connected)child.send(m,e=>{if(e)error('Se perdió la conexión con el bot.')})
  else if(m.event==='player')error('Enciende el bot para controlar la cola.')
 }
 const drive=require('./drive.cjs')(root,log,()=>send({event:'refresh'}))
 data.drive=drive.data
 function scan(force=false){
  if(!force&&Date.now()-lastScan<5000)return
  lastScan=Date.now();drive.scan()
  try{data.catalog=[...library(path.join(root,'cine','catalogo')).values()].slice(-500).map(x=>({id:x.id,title:x.title.slice(0,140),duration:x.duration,profiles:x.profiles.slice(0,6).map(Number)}))}
  catch{data.catalog=[]}
 }
 function yt(){
  if(data.updating)return
  const exe=['node_modules/yt-dlp-exec/bin/yt-dlp.exe','node_modules/youtube-dl-exec/bin/yt-dlp.exe','bin/yt-dlp.exe','yt-dlp.exe'].map(x=>path.join(root,x)).find(x=>fs.existsSync(x))
  if(!exe){data.yt='Ejecutable ausente';error('Falta yt-dlp.exe en la carpeta del bot o sus dependencias.');return}
  data.updating=true;data.yt='Actualizando…';log('Consultando actualizaciones de yt-dlp.')
  updater=execFile(exe,['--ignore-config','-U'],{cwd:root,windowsHide:true,timeout:120000},(e,out)=>{
   data.updating=false;updater=null
   if(e){data.yt='Revisión fallida';error('No se pudo actualizar yt-dlp. Revisa la conexión y los permisos de escritura.');return}
   prefs.updated=Date.now();save()
   data.yt='Al día · '+(out.match(/20\d\d\.\d\d\.\d\d/g)?.at(-1)||new Date().toLocaleDateString('es-CL'))
   log('yt-dlp está actualizado.')
  })
 }
 async function video(o){
  if(abort)return error('Ya hay un video en preparación.')
  abort=new AbortController()
  data.job={title:path.parse(o.file).name.slice(0,96),phase:'Analizando',percent:0,busy:true}
  log('Analizando el video local.')
  try{
   await prepare({file:o.file,mode:o.mode,quality:o.quality,root,signal:abort.signal,update:x=>{
    const old=data.job;data.job={...x,busy:true}
    if(x.warning)log(x.warning,'warn')
    else if(x.phase!==old.phase||x.engine!==old.engine)log(x.phase+' · '+x.engine)
   }})
   scan(true);send({event:'refresh'});log('Video disponible en el catálogo de Cinema.')
  }catch(e){
   data.job.phase=abort.signal.aborted?'Cancelado':'Error'
   if(abort.signal.aborted)log('Preparación cancelada.')
   else error(e.code||e instanceof SyntaxError?'No se pudo leer el video o ejecutar FFmpeg. Verifica el archivo, el espacio y la instalación.':e.message.slice(0,160))
  }finally{data.job.busy=false;abort=null;changed()}
 }
 function action(o){
  switch(o.op){
   case 'config':{
    const old=data.config
    data.config=normalize(o.config||{})
    if(!save()){data.config=old;break}
    send({event:'cfg',cfg:data.config});log('Ajustes guardados.');break
   }
   case 'hosts':
    if(!getChild()?.connected)error('Conecta el bot a Discord para editar los anfitriones.')
    else send({event:'hosts',guild:o.guild,user:o.user,action:o.action})
    break
   case 'drive':drive.action(o);break
   case 'yt':yt();break
   case 'prepare':if(typeof o.file==='string')video(o);break
   case 'cancel':abort?.abort();break
   case 'player':send({event:'player',action:o.action,current:o.current,guild:o.guild,key:o.key});break
  }
 }
 function started(child){
  log('Iniciando el proceso de Discord.')
  const read=(stream,isErr)=>require('node:readline').createInterface({input:stream}).on('line',line=>{
   if(!line.trim()||child!==getChild())return
   // Only emit recognized events. Never forward raw credentials, paths or chat.
   if(/Falta la URL del túnel/.test(line))return
   if(/RIOT FAIL|Error en lolrank/i.test(line))error('Riot no respondió correctamente. Revisa su configuración por separado.')
   else if(/yt-dlp/i.test(line)&&isErr){
    const known=[
     [/403|forbidden/i,'HTTP 403. El proveedor rechazó la solicitud.'],
     [/429|too many requests/i,'HTTP 429. Demasiadas solicitudes. Espera antes de reintentar.'],
     [/ECONNRESET|10054|connection reset/i,'La conexión se interrumpió.'],
     [/timeout|timed out|ETIMEDOUT/i,'Se agotó el tiempo de espera.'],
     [/sign in|login required|private video/i,'El contenido requiere iniciar sesión o es privado.'],
     [/requested format|no video formats/i,'El formato solicitado no está disponible.'],
     [/unavailable|removed|not available/i,'El contenido no está disponible.'],
     [/JS runtime|challenge|signature/i,'No se completó la verificación del reproductor. Revisa las versiones de Node.js y yt-dlp.'],
     [/ENOENT|not found|no such file/i,'Falta el ejecutable o una dependencia.'],
     [/JSON|Unexpected token/i,'La respuesta de metadatos no era válida.'],
     [/maxBuffer|larger than/i,'Los metadatos superaron el tamaño admitido.'],
     [/DNS|resolve|ENOTFOUND/i,'Error de resolución de red.']
    ].find(([pattern])=>pattern.test(line))
    const warning=/WARNING:|reintentando/i.test(line)
    log('yt-dlp · '+(known?.[1]||(warning?'Advertencia del extractor.':'No se pudo preparar el enlace. Causa sin identificar.')),warning?'warn':'error')
   }
   else if(/403|forbidden/i.test(line))error('El proveedor rechazó la solicitud (403).')
   else if(/ECONNRESET|ETIMEDOUT/.test(line))error('Conexión interrumpida o agotada.')
   else if(/TokenInvalid|invalid token/i.test(line))error('Discord rechazó la credencial del bot.')
   else if(/MODULE_NOT_FOUND/.test(line))error('Falta una dependencia de Node.js.')
   else if(/\[Cinema\]/.test(line))isErr?error('Cinema informó un problema. Revisa la configuración y el canal.'):log('Servidor local de Cinema preparado.')
   else if(/yt-dlp/i.test(line))log('yt-dlp · '+(isErr?'Aviso durante la reproducción':'Motor detectado'),isErr?'warn':'info')
   else if(isErr&&/Error|Fail/i.test(line))error('El proceso del bot informó un error.')
  })
  read(child.stdout,false);read(child.stderr,true)
  if(data.config.auto&&Date.now()-(prefs.updated||0)>=86400000)yt()
 }
 const daily=setInterval(()=>{
  if(getChild()&&data.config.auto&&Date.now()-(prefs.updated||0)>=86400000)yt()
 },86400000).unref()
 function receive(m){
  if(m?.event==='stats'){
   const prev=data.stats?.players?.[0],now=m.stats.players[0]
   data.stats=m.stats
   if(now?.key&&prev?.key!==now.key)log('Reproduciendo · '+now.title)
   if(prev&&!now)log('Reproducción finalizada.')
   changed()
  }
  if(m?.event==='hostResult')log(m.message)
  if(m?.event==='problem')error(m.message)
  if(m?.event==='controlled')log('Control enviado · '+m.action)
 }
 return {data,started,action,receive,log,scan,close(){closed=true;updater?.kill();clearInterval(daily);abort?.abort();updater?.kill()}}
}
module.exports=monitor
