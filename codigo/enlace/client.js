'use strict'
const $=id=>document.getElementById(id)
let session='',code='',poll,frameTimer,seq=0,preview='',filesKey='',upload,live=false
const amount=new Intl.NumberFormat('es-CL',{maximumFractionDigits:2})
const size=n=>n<1024?n+' B':n<1024**2?amount.format(n/1024)+' KiB':n<1024**3?amount.format(n/1024**2)+' MiB':amount.format(n/1024**3)+' GiB'
const url=(path,q={})=>path+'?'+new URLSearchParams({session,...q})
const err=e=>$('error').textContent=e.message||e
async function post(path,q={}){
 const res=await fetch(url(path,q),{method:'POST',body:''})
 if(!res.ok){const e=Error(await res.text());e.status=res.status;throw e}
 return res.status===204?null:res.json()
}
function state(id){
 for(const k of ['off','waiting','pending','connected'])$(k).hidden=id!==k
 $('pair').hidden=id==='connected'
 $('net').disabled=$('refresh').disabled=id!=='off'
 $('stop').hidden=id==='off'
 $('badge').classList.toggle('on',id==='connected')
}
async function networks(){
 try{
  const addresses=await post('networks')
  $('net').replaceChildren(...addresses.map(a=>new Option(a.Name+' · '+a.IP,a.IP)))
  if(!addresses.length)$('net').add(new Option('Sin IPv4 privada',''))
  $('start').disabled=!addresses.length
  err(addresses.length?'':'Conecta el PC a una red local privada y pulsa Actualizar.')
 }catch(e){err(e)}
}
function clearPreview(){
 if(preview)URL.revokeObjectURL(preview)
 preview='';$('screen').removeAttribute('src');$('screen').hidden=true;$('idle').hidden=false
 $('stats').textContent='Esperando a Android';seq=0
}
function reset(){
 stopVideo()
 clearTimeout(poll);clearTimeout(frameTimer);upload?.abort();live=false
 if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
 session='';filesKey='';code='';$('qr').removeAttribute('src');$('pin').textContent=''
 $('progress').textContent='';$('progress').classList.remove('problem');$('list').replaceChildren();$('badge').textContent='Sin conexión'
 desktopOffer=null;direction(false);$('display').replaceChildren();$('monitorError').textContent=''
 clearPreview();state('off')
}
async function stop(){
 const id=session
 reset()
 if(id)await post('stop',{session:id}).catch(()=>{})
}
async function start(){
 $('start').disabled=true;err('')
 try{
  if(session)await stop()
  const data=await post('start',{ip:$('net').value})
  session=data.id;$('qr').src=data.qr;state('waiting');$('badge').textContent='Esperando teléfono'
  statusLoop(session)
 }catch(e){err(e)}finally{$('start').disabled=false}
}
function render(d){
 const items=d.files||[]
 const free=d.maxBytes-d.reserved
 $('usage').textContent=size(d.reserved)+' / '+size(d.maxBytes)
 $('capacity').max=d.maxBytes
 $('capacity').value=d.reserved
 $('slots').textContent=d.slotsUsed+' de '+d.maxFiles+' archivos · '+(free?size(free)+' libres':'Sin espacio')
 $('limit').textContent=d.monitor?.compatible===false?'Tu APK anterior admite 1 GiB por archivo. Instala Enlace 1.2.0 para usar 10 GiB.':'Hasta '+size(d.maxFileBytes)+' por archivo y '+size(d.maxBytes)+' en total entre ambos equipos.'

 const key=JSON.stringify(items)
 if(key===filesKey)return
 filesKey=key
 $('list').replaceChildren()
 if(!items.length)$('list').textContent='Aún no hay archivos.'
 for(const f of items.slice().reverse()){
  const row=document.createElement('div'),info=document.createElement('div'),name=document.createElement('b'),note=document.createElement('span')
  row.className='file';name.textContent=f.Name;note.textContent=(f.FromPhone?'De Android':'Para Android')+' · '+size(f.Size)
  info.append(name,note);row.append(info)
  if(f.FromPhone){
   const save=document.createElement('a');save.download=f.Name;save.href=url('file',{id:f.ID});save.textContent='Guardar';row.append(save)
  }
  const del=document.createElement('button');del.textContent='×';del.title='Quitar de la sesión';del.setAttribute('aria-label','Quitar '+f.Name)
  del.onclick=()=>post('remove',{id:f.ID}).catch(err);row.append(del);$('list').append(row)
 }
}
async function statusLoop(id){
 if(!session||session!==id)return
 let delay=750
 try{
  const d=await post('status',{avc:avcSupported?1:0})
  if(id!==session)return
  if(!d.phone){
   $('time').textContent='Caduca en '+Math.floor(d.ttl/60)+':'+String(d.ttl%60).padStart(2,'0')
  }else if(!d.approved){
   state('pending');code=d.code;$('phone').textContent=d.phone;$('pin').textContent=code;$('qr').removeAttribute('src')
  }else{
   state('connected');$('badge').textContent=d.phone+(d.away?' · Sin respuesta':d.receiving?' · Recibiendo':' · Conectado')
   render(d);monitorStatus(d)
   if(d.video){
    if(live){live=false;clearTimeout(frameTimer);clearPreview()}
    if(!view||view.id!==d.video)watchVideo(d.video)
   }else if(view)stopVideo()
   if(!d.seq&&seq)clearPreview()
   if(d.seq&&!live){live=true;frames(id)}
  }
 }catch(e){if(id!==session)return;if(e.status===410)reset();err(e)}
 if(id===session)poll=setTimeout(()=>statusLoop(id),delay)
}
async function frames(id){
 if(session!==id||!live)return
 try{
  const r=await fetch(url('frame',{since:seq}))
  if(id!==session||!live)return
  if(r.status===204){
   if(!r.headers.get('X-Frame')){clearPreview();live=false;return}
  }else if(r.ok){
   const blob=await r.blob();if(id!==session||!live)return
   if(preview)URL.revokeObjectURL(preview)
   preview=URL.createObjectURL(blob);seq=Number(r.headers.get('X-Frame'))
   $('screen').src=preview;$('screen').hidden=false;$('idle').hidden=true
   $('stats').textContent='Compatible · JPEG'
  }else{live=false;return}
 }catch{live=false;return}
 frameTimer=setTimeout(()=>frames(id),85)
}
function put(file){
 return new Promise((resolve,reject)=>{
  const x=upload=new XMLHttpRequest()
  x.open('POST',url('put',{name:file.name}))
  x.upload.onprogress=e=>{$('bar').value=e.loaded/Math.max(file.size,1)*100}
  x.onload=()=>x.status===204?resolve():reject(Error(x.responseText))
  x.onerror=x.onabort=()=>reject(Error('Transferencia interrumpida.'))
  x.send(file)
 })
}
async function send(files){
 if(!session||$('choose').disabled||!files.length)return
 const id=session
 $('choose').disabled=true;$('progress').textContent='';$('progress').classList.remove('problem');err('')
 try{
  const d=await post('status',{avc:avcSupported?1:0})
  if(id!==session)return
  render(d)
  if(d.monitor?.compatible===false&&files.some(file=>file.size>1024**3))throw Error('Actualiza Android a Enlace 1.2.0 para recibir archivos de más de 1 GiB.')
  const large=files.find(file=>file.size>d.maxFileBytes)
  if(large)throw Error(large.name+' supera el límite de '+size(d.maxFileBytes)+' por archivo.')
  const total=files.reduce((sum,file)=>sum+file.size,0)
  if(files.length>d.maxFiles-d.slotsUsed)throw Error('La sesión admite hasta '+d.maxFiles+' archivos. Guarda y quita algunos antes de enviar esta selección.')
  const free=d.maxBytes-d.reserved
  if(!free)throw Error('La sesión está llena. Guarda y quita archivos para liberar espacio.')
  if(total>free)throw Error('La selección supera el espacio disponible por '+size(total-free)+'. Guarda y quita archivos o elige menos.')
  $('bar').hidden=false
  for(const file of files){
   if(session!==id)return
   $('bar').value=0;$('progress').textContent='Enviando '+file.name
   await put(file)
  }
  if(id===session)$('progress').textContent='Disponible en Android. Pulsa Guardar en el teléfono.'
 }catch(e){if(id===session){$('progress').classList.add('problem');$('progress').textContent=e.message||String(e)}}finally{upload=null;$('bar').hidden=true;$('choose').disabled=false}
}
$('choose').onclick=()=>$('picker').click()
$('picker').onchange=()=>{send([...$('picker').files]);$('picker').value=''}
window.ondragover=e=>{e.preventDefault();$('choose').classList.add('drag')}
window.ondragleave=()=>$('choose').classList.remove('drag')
window.ondrop=e=>{e.preventDefault();$('choose').classList.remove('drag');if(!$('classic').hidden&&!$('connected').hidden)send([...e.dataTransfer.files])}
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await $('viewer').requestFullscreen()}catch(e){err(e)}}
document.onfullscreenchange=()=>$('full').textContent=document.fullscreenElement?'Salir':'Ampliar'
$('back').onclick=()=>parent.postMessage('library',location.origin)
$('accept').onclick=()=>post('accept',{code}).catch(err)
$('refresh').onclick=networks;$('start').onclick=$('renew').onclick=start
$('stop').onclick=$('reject').onclick=stop
window.addEventListener('pagehide',()=>{if(session)navigator.sendBeacon(url('stop'),'')})

let desktopOffer=null,monitorBusy=false,phoneLive=false
function direction(usePC){
 $('pcView').setAttribute('aria-pressed',String(usePC))
 $('phoneView').setAttribute('aria-pressed',String(!usePC))
 $('mobilePanel').hidden=usePC
 $('monitorPanel').hidden=!usePC
}
function monitorControls(){
 const ready=!!desktopOffer?.id
 $('phoneView').disabled=ready
 $('monitorConfig').hidden=ready
 $('monitorReady').hidden=!ready
 $('shareDesktop').disabled=monitorBusy||!desktopOffer?.compatible||!$('display').value||phoneLive
 $('monitorStop').disabled=monitorBusy
 $('rescan').disabled=monitorBusy
 $('monitorNote').textContent=ready?'':!desktopOffer?.compatible?'Instala Enlace 1.2.0 en Android para recibir el escritorio.':phoneLive?'Detén la transmisión de Android para compartir el escritorio.':desktopOffer.message||''
}
function monitorStatus(d){
 desktopOffer=d.monitor||{}
 phoneLive=!!(d.video||d.seq)
 const m=desktopOffer
 if(m.id){
  direction(true)
  $('deskTitle').textContent=m.live?'Compartiendo pantalla':'Tu PC está listo'
  $('deskTip').textContent=m.live?'Arrastra una ventana al otro escritorio. También puedes usar Win + Mayús + ← o →.':'En Enlace para Android, abre Pantalla y pulsa Ver escritorio extendido.'
  $('monitorName').textContent=m.display
  $('monitorStatus').textContent=m.live?'En vivo · Para salir, toca la pantalla del teléfono o pulsa Detener.':'Esperando al teléfono · '+m.seconds+' s'
  $('monitorStop').textContent=m.live?'Detener transmisión':'Cancelar invitación'
 }else{
  $('deskTitle').textContent='Amplía tu escritorio'
  $('deskTip').textContent='Arrastra ventanas a la pantalla extendida de Windows para verlas en tu teléfono.'
 }
 monitorControls()
}
async function monitorAction(action){
 if(monitorBusy||!session)return
 const id=session
 monitorBusy=true;$('monitorError').textContent='';monitorControls()
 try{
  if(action==='monitors'){
   const items=await post(action)
   if(id!==session)return
   const old=$('display').value
   $('display').replaceChildren(new Option(items.length?'Elige la pantalla que quieres mostrar':'No hay pantallas extendidas',''),...items.map(x=>new Option(x.name,x.id)))
   if(items.some(x=>x.id===old))$('display').value=old
   $('display').disabled=!items.length
   $('monitorHelp').hidden=!!items.length
  }else{
   await post(action,action==='monitor-share'?{display:$('display').value,quality:$('preset').value}:{})
   if(id!==session)return
   if(action==='monitor-share'||action==='monitor-end'){
    const d=await post('status',{avc:avcSupported?1:0})
    if(id===session)monitorStatus(d)
   }
  }
 }catch(e){if(session===id)$('monitorError').textContent=e.message||String(e)}
 finally{monitorBusy=false;monitorControls()}
}
$('pcView').onclick=()=>{direction(true);if(!desktopOffer?.id)monitorAction('monitors')}
$('phoneView').onclick=()=>direction(false)
$('rescan').onclick=()=>monitorAction('monitors')
$('display').onchange=monitorControls
$('shareDesktop').onclick=()=>monitorAction('monitor-share')
$('monitorStop').onclick=()=>monitorAction('monitor-end')
$('driver').onclick=()=>monitorAction('monitor-driver')
$('displays').onclick=()=>monitorAction('monitor-settings')

networks()
