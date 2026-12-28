'use strict'
const path=require('node:path')
const fs=require('node:fs')
const http=require('node:http')
const {randomBytes}=require('node:crypto')
const {fork,spawn}=require('node:child_process')
const {checkPort}=require('./archivos/iniciar.cjs')
const allowed=/^\/(?:app\.js|cine\.css|vendor\.js|logo\.webp|inter\.woff2|media\/[a-z0-9_./-]+)?$/i
const validURL=s=>/^https:\/\/[a-z0-9.-]+$/i.test(s)&&new URL(s).origin===s
function create(root,{group=false,origin='',notify=()=>{},run,connect,kit=null,check=checkPort}={}){
 let child,tunnel,publicURL=origin,secret='',ready=false,wants=false,waiting=false,epoch=0,timeout,tunnelTimeout,last=-Infinity,closed=false
 let state={Phase:'idle',Cinema:'idle',Message:''}
 let restart=null,releaseTurn=null,leaving=Promise.resolve()
 function release(){if(releaseTurn){leaving=releaseTurn();releaseTurn=null}}
 const snapshot=()=>({...state,Group:group,Admin:true,Ready:true,URL:publicURL,Details:panel.data})
 const emit=()=>{if(!closed)notify(snapshot())}
 const panel=require('./monitor.cjs')(root,()=>child,emit)
 const timer=setInterval(()=>{panel.scan();if(!group)emit()},1000).unref()
 panel.scan()
 function update(fields){
  Object.assign(state,fields)
  if(fields.Message)panel.log(fields.Message,/Falta|no |cerró|ocupado|perdió/i.test(fields.Message)?'error':'info')
  else emit()
 }
 const info=Message=>update({Message})
 function send(url){
  if(child?.connected&&ready)child.send({event:'url',url},e=>{if(e)info('Se perdió la conexión con Cinema.')})
 }
 function dropTunnel(){
  clearTimeout(tunnelTimeout)
  const proc=tunnel;tunnel=null;publicURL=origin
  if(proc&&proc.exitCode==null)proc.kill()
 }
 function stopCinema(message='Cinema está apagado.'){
  wants=false;send('')
  if(!group)dropTunnel()
  update({Cinema:'idle',Message:message})
 }
 function stop(){
  epoch++;waiting=false;clearTimeout(timeout)
  stopCinema('');ready=false;secret=''
  if(child){update({Phase:'stopping'});child.kill()}
  else update({Phase:'idle'})
 }
 function openTunnel(){
  if(publicURL||tunnel)return
  let proc
  try{
   if(connect)proc=connect(server.address().port)
   else{
    const exe=require(path.join(root,'cine','tunel.cjs')).locate(process.env,root)
    if(!exe)throw Error()
    proc=spawn(exe,['tunnel','--url','http://127.0.0.1:'+server.address().port],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']})
   }
  }catch{stopCinema('Falta cloudflared. El bot puede seguir en línea.');return}
  tunnel=proc
  function fail(){
   if(proc!==tunnel)return
   dropTunnel()
   stopCinema('Cloudflare no está disponible. Revisa el túnel y vuelve a intentarlo.')
   if(group)console.error('Túnel de grupo cerrado. Reinicia el servicio y actualiza la dirección del grupo.')
  }
  let log='',address='',registered=false
  function read(buf){
   if(proc!==tunnel||publicURL)return
   log=(log+buf).slice(-8192)
   address=log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|\|)/i)?.[0]||address
   registered ||= /registered tunnel connection/i.test(log)
   if(!address||!registered)return
   clearTimeout(tunnelTimeout);publicURL=address
   if(group)publish()
   emit();sync()
  }
  proc.on('exit',fail);proc.on('error',fail)
  proc.stderr.on('data',read);proc.stdout.on('data',read)
  tunnelTimeout=setTimeout(fail,60000)
 }
 function sync(){
  if(!wants||!ready||state.Phase!=='online')return
  if(publicURL)send(publicURL)
  else openTunnel()
 }
 async function start(cinema){
  if(closed||state.Phase==='stopping')return
  if(cinema){wants=true;update({Cinema:'starting',Message:'Preparando Cinema…'})}
  if(child||waiting){sync();return}
  waiting=true
  const gen=++epoch
  update({Phase:'starting',Message:'Conectando con Discord…'})
  try{await check()}catch{
   if(gen===epoch){waiting=false;wants=false;update({Phase:'idle',Cinema:'idle',Message:'El puerto 3817 está ocupado. Cierra la otra instancia del bot.'})}
   return
  }
  if(gen!==epoch)return
  if(kit?.channel){
   info('Comprobando si otro PC tiene el bot en línea…')
   try{
    await leaving
    if(gen!==epoch)return
    const release=await require('./turno.cjs').reserve(kit,()=>{
     if(gen!==epoch)return
     restart=null;stop();info('Se perdió el turno de Discord. Se detuvo esta copia para evitar duplicados.')
    })
    if(gen!==epoch){await release();return}
    releaseTurn=release
   }catch(e){
    if(gen===epoch){waiting=false;wants=false;update({Phase:'idle',Cinema:'idle',Message:e.safe||'No se pudo comprobar el turno. Revisa tu conexión a Discord.'})}
    return
   }
  }
  waiting=false;ready=false
  secret=randomBytes(32).toString('hex')
  const opts={cwd:root,env:{...process.env,CP_CINE_URL:'',CP_PANEL_KEY:secret,CP_PREFS:JSON.stringify(panel.data.config)},windowsHide:true,stdio:['ignore','pipe','pipe','ipc']}
  try{child=run?run(opts):fork(path.join(__dirname,'arranque.cjs'),[],opts)}
  catch{release();wants=false;update({Phase:'idle',Cinema:'idle',Message:'No se pudo iniciar el bot local.'});return}
  let loginProblem=""
  const current=child
  panel.started(current)
  function finish(){
   if(current!==child)return
   let normal=state.Phase==='stopping'
   release();child=null;ready=false;secret='';clearTimeout(timeout)
   stopCinema(normal?state.Message:loginProblem||'El bot se cerró. Revisa la conexión y los archivos del Hub.')
   panel.data.stats=null
   update({Phase:'idle'})
   if(restart!==null&&!closed){const cinema=restart;restart=null;start(cinema)}
  }
  current.once('exit',finish);current.once('error',finish)
  current.on('message',m=>{
   if(current!==child||state.Phase==='stopping')return
   if(m?.event==='needLogin'&&kit){
    current.send({event:'portableLogin',value:kit.token},e=>{if(e&&current===child)info('No se pudo activar el cliente portátil.')})
    return
   }
   if(m?.event==='loginFailed'&&kit){
    loginProblem=m.reason==='invalid'?'Discord rechazó el token. Pulsa Olvidar token e inserta uno válido.':m.reason==='intent'?'Activa Message Content Intent en la aplicación del bot en Discord.':'No se pudo establecer la conexión con Discord. Revisa internet y vuelve a intentar.'
    return
   }
   panel.receive(m)
   if(m?.event==='ready'&&state.Phase!=='online'){clearTimeout(timeout);update({Phase:'online',Message:'Bot conectado a Discord.'});sync()}
   if(m?.event==='cinema'){ready=true;sync()}
   if(m?.event==='active'&&m.value&&wants&&state.Cinema!=='online')update({Cinema:'online',Message:'Cinema listo. Abre la sala desde el canal de voz.'})
  })
  timeout=setTimeout(()=>{if(current===child){stop();info('Discord no confirmó la conexión. Revisa el bot local.')}},60000)
 }
 function command(op){
  if(typeof op==='string'&&op.startsWith('{')){
   try{panel.action(JSON.parse(op))}catch{panel.log('Solicitud inválida.','error')}
   return
  }
  switch(op){
   case 'restart':if(child&&state.Phase!=='stopping'){restart=wants;stop()}else if(!child&&!waiting)start(false);break
   case 'start':
    if(state.Phase==='online')return 'El bot ya está en línea.'
    if(state.Phase==='starting')return 'El bot ya se está iniciando.'
    if(state.Phase==='idle')start(false)
    break
   case 'cinema':if(state.Cinema==='idle')start(true);break
   case 'cinema-off':stopCinema();break
   case 'stop':restart=null;stop();break
  }
 }
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  const end=code=>{res.writeHead(code);res.end()}
  if(group&&['/cp/status','/cp/start','/cp/cinema'].includes(req.url)){
   if(req.method!=='POST'||req.headers.origin||req.headers['x-cuatro-peso']!=='13')return end(403)
   let op=req.url.slice(4)
   if(op!=='status'&&state.Phase==='idle'){
    if(Date.now()-last<12000)return end(429)
    last=Date.now()
   }
   const answer=command(op)
   res.setHeader('Content-Type','application/json')
   return res.end(JSON.stringify({Phase:state.Phase,Cinema:state.Cinema,Message:answer||state.Message,Group:true,Prefix:panel.data.config.prefix}))
  }
  if(!child||!ready||!wants||state.Cinema!=='online')return end(503)
  const p=req.url.split('?')[0]
  if(!(['GET','HEAD'].includes(req.method)&&allowed.test(p))&&!(req.method==='POST'&&['/state','/login','/control'].includes(p)))return end(404)
  if(Number(req.headers['content-length'])>4096)return end(413)
  const proxy=http.request({host:'127.0.0.1',port:3817,path:req.url,method:req.method,agent:false,
   headers:{'content-type':req.headers['content-type']||'','x-cp-internal':secret}},r=>{
    if(res.destroyed)return r.destroy()
    res.writeHead(r.statusCode,r.headers);r.on('error',()=>res.destroy());r.pipe(res)
   })
  proxy.setTimeout(45000,()=>proxy.destroy())
  proxy.on('error',()=>res.headersSent?res.destroy():end(502))
  res.on('close',()=>proxy.destroy());req.on('error',()=>proxy.destroy());req.pipe(proxy)
 })
 server.requestTimeout=15000
 function publish(){
  console.log('Dirección del grupo',publicURL)
  const config=path.resolve(__dirname,'../../..','grupo-auto.json')
  try{fs.writeFileSync(config,JSON.stringify({url:publicURL})+'\n');console.log('Abre el Hub en este PC y pulsa Crear ZIP para amigos. No cierres esta ventana.')}
  catch{console.log('Guarda la dirección en grupo.json dentro del Hub.')}
 }
 return {server,command,state,snapshot,begin(){if(group){if(publicURL)publish();else openTunnel()}},close(){
  closed=true;clearInterval(timer);panel.close();stop();dropTunnel();server.close();server.closeAllConnections()
 }}
}
module.exports={create}
async function main(){
 const group=process.argv.includes('--grupo')
 const origin=group?(process.env.CP_GROUP_URL||'').trim().replace(/\/$/,''):''
 if(origin&&!validURL(origin))throw Error('CP_GROUP_URL debe ser un origen HTTPS sin rutas.')
 const root=process.cwd()
 for(const f of ['index.js','cine/servidor.cjs','cine/config.local.json','cine/web/vendor.js']){
  if(!fs.existsSync(path.join(root,f))){console.error('Falta '+f+' en la instalación privada.');process.exit(1)}
 }
 let kit=null
 if(process.argv.includes('--integrado')||fs.existsSync(path.join(root,'anfitrion.cp'))){
  if(group||!process.argv.includes('--panel'))throw Error('Abre el paquete portátil desde Cuatro Peso Hub.')
  let raw=''
  for await(const chunk of process.stdin){raw+=chunk;if(raw.length>2048)throw Error('Activación inválida.')}
  kit=JSON.parse(raw)
  if(typeof kit.token!=='string'||!kit.token)throw Error('Falta la activación.')
 }
 const ui=create(root,{group,origin,kit})
 let touched=Date.now()
 const key=randomBytes(32).toString('hex'),privateFile=path.join(root,'.cp14.json')
 // Never route this listener through the Cloudflare gateway.
 const admin=http.createServer((req,res)=>{
  if(req.method!=='POST'||req.url!=='/'||req.headers.origin||req.headers['x-local-key']!==key){res.writeHead(403);return res.end()}
  let body=''
  req.on('data',chunk=>{body+=chunk;if(body.length>16384)req.destroy()})
  req.setEncoding('utf8')
  req.on('end',()=>{
   touched=Date.now()
   if(body==='lock-kit'){
    const view=ui.snapshot(),d=view.Details
    if(group||view.Phase!=='idle'||d.job?.busy||d.drive?.busy ){res.writeHead(409);res.end();return}
    res.end(JSON.stringify(view),()=>setImmediate(quit));return
   }
   const answer=ui.command(body),view=ui.snapshot()
   if(answer)view.Message=answer
   res.end(JSON.stringify(view))
  })
 })
 let ending=false
 function quit(){if(ending)return;ending=true;ui.close();
  {admin.close();admin.closeAllConnections()
   try{if(JSON.parse(fs.readFileSync(privateFile)).key===key)fs.unlinkSync(privateFile)}catch{}
  }
  if(group)try{fs.unlinkSync(path.resolve(__dirname,'../../..','grupo-auto.json'))}catch{}
  setTimeout(()=>process.exit(0),1500).unref()}
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,quit)
 const port=origin?Number(process.env.PORT||3820):0
 // A single loopback listener also serializes simultaneous launches by two Hubs.
 admin.on('error',()=>{console.error('Ya hay un gestor o el puerto 3818 está ocupado. Si es local, apaga el bot y cierra el Hub antes de iniciar el servicio de grupo.');process.exit(1)})
 admin.listen(3818,'127.0.0.1',()=>{
  ui.server.listen(port,origin?(process.env.CP_BIND||'127.0.0.1'):'127.0.0.1',()=>{
   const tmp=privateFile+'.'+process.pid
   fs.writeFileSync(tmp,JSON.stringify({key,port:admin.address().port}),{mode:0o600,flag:'wx'})
   fs.renameSync(tmp,privateFile)
   if(group){
    console.log('Servicio iniciado en el puerto',ui.server.address().port)
    ui.begin()
   }else setInterval(()=>{
    const {Phase,Details:d}=ui.snapshot()
    if(Phase!=='idle'||d.job?.busy||d.drive?.busy||d.updating)touched=Date.now()
    if(Date.now()-touched>30000)quit()
   },2000).unref()
  })
 })
}

if(require.main===module)main().catch(()=>{console.error('No se pudo iniciar el gestor local. Revisa la instalación.');process.exit(1)})
