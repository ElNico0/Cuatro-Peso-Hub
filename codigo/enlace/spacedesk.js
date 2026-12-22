'use strict'
// This panel uses the local Hub only. The official Android Viewer talks to the driver.
;(()=>{
 const el=id=>document.getElementById(id)
 let last=null,timer,sequence=0,pending=false
 const busy=phase=>['download','verify','install','remove'].includes(phase)
 const labels={running:'En ejecución',stopped:'Detenido',missing:'Sin instalar',unknown:'Sin confirmar',pending:'Cambiando…'}
 const dialog=el('sdConfirm')
 const actionButtons=['sdRefresh','sdInstall','sdRemove','sdConsole','sdExtend','sdCancel']
 const fail=e=>{el('sdError').textContent=e.message||String(e)}
 async function api(action){
  const request=await fetch('spacedesk/'+action,{method:'POST',cache:'no-store',headers:{'X-Hub-Confirm':action},body:''})
  if(!request.ok)throw Error((await request.text()).trim()||'No se completó la acción.')
  return request.status===204?null:request.json()
 }
 function panel(open){
  el('desk').hidden=!open
  el('classic').hidden=open
  el('classicTab').setAttribute('aria-pressed',String(!open))
  el('deskTab').setAttribute('aria-pressed',String(open))
  el('badge').hidden=open
  el('stop').textContent=open?'Desconectar Enlace':'Desconectar'
  clearTimeout(timer)
  if(open){
   el('sdError').textContent=''
   if(!el('sdQr').hasAttribute('src'))api('qr').then(data=>{
    el('sdQr').src=data.qr;el('sdQr').hidden=false
   }).catch(fail)
   refresh()
  }
  window.scrollTo(0,0)
 }
 function mode(wired){
  el('sdWired').hidden=!wired;el('sdNetwork').hidden=wired
  el('sdWifi').setAttribute('aria-pressed',String(!wired))
  el('sdCable').setAttribute('aria-pressed',String(wired))
 }
 function render(data){
  const s=data.system,j=data.job,working=busy(j.Phase)
  const chip=el('sdChip')
  chip.className='sd-state'
  let state='Opcional',intro='Instala el controlador oficial para Windows x64. Funciona sin Virtual Driver Control.'
  if(!s.Available){state='No disponible';intro='Esta integración requiere Windows 10 u 11 de 64 bits.'}
  else if(working){state='En curso';intro='Sigue las indicaciones del asistente de Windows.'}
  else if(s.Installed){
   if(s.Service==='running'){
    chip.classList.add('online')
    state='Instalado'
    intro='Abre la consola y comprueba que Driver esté en ON. El visor de Android se conecta directamente a tu PC.'
   }else{
    chip.classList.add('warn')
    state='Revisar servicio'
    intro=s.Service==='stopped'?'El servicio está detenido. Revisa la consola de spacedesk o reinicia el PC.':'Windows detectó el controlador. Comprueba la consola y si hay un reinicio pendiente.'
   }
  }
  chip.textContent=state
  el('sdIntro').textContent=intro
  el('sdVersion').textContent=s.Version||(!s.Available?'—':s.Installed?'Detectado':'Sin instalar')
  el('sdService').textContent=labels[s.Service]||'—'
  el('sdInstall').hidden=!s.Available||s.Installed
  el('sdInstall').textContent='Instalar spacedesk '+data.version
  el('sdConsole').hidden=!s.Console
  el('sdRemove').hidden=!s.Installed
  el('sdRemove').textContent=s.CanRemove?'Desinstalar':'Desinstalar en Windows ↗'
  el('sdJob').hidden=!j.Message
  el('sdJob').classList.toggle('problem',j.Phase==='error')
  el('sdMessage').textContent=j.Message||''
  el('sdProgress').hidden=el('sdCancel').hidden=j.Phase!=='download'
  el('sdProgress').max=data.bytes;el('sdProgress').value=j.Received
  el('sdIP').textContent=s.Addresses?.length?s.Addresses.join(' · '):'Sin dirección de red privada'
  el('sdDisplay').textContent=s.Identified?'Pantalla de spacedesk activa':s.Screens>0?'Pantallas extendidas · '+s.Screens:s.Screens<0?'Comprueba la configuración':'Conecta el teléfono para extender'
  el('sdDisplayTip').textContent=s.Identified?'Arrastra una ventana al teléfono o muévela con Win + Mayús + ← o →.':s.Screens>0?'Windows ya tiene un escritorio extendido. Usa Identificar en Configuración de pantalla para ubicar el teléfono.':'Con el visor conectado, pulsa Extender escritorio o usa Win + P → Extender. Después ordena las pantallas en Windows.'
  for(const id of actionButtons)el(id).disabled=pending||working&&id!=='sdCancel'
  el('sdExtend').disabled=pending||working||!s.Installed||s.Service==='stopped'||s.Identified
 }
 async function refresh(){
  clearTimeout(timer)
  const id=++sequence
  try{
   const result=await api('status')
   if(id!==sequence)return
   last=result
   render(result)
  }catch(e){if(id===sequence)fail(e)}
  finally{
   if(id===sequence&&!el('desk').hidden&&!pending)
    timer=setTimeout(refresh,busy(last?.job.Phase)?650:5000)
  }
 }
 async function act(op){
  if(pending)return
  pending=true;sequence++;clearTimeout(timer)
  if(last)render(last)
  el('sdError').textContent=''
  try{await api(op)}catch(e){fail(e)}
  finally{pending=false;await refresh()}
 }
 function confirmOp(op){
  if(!last||pending||dialog.open||busy(last.job.Phase))return
  const choices={
   install:['Instalar spacedesk','El Hub descargará el MSI x64 de datronicsoft ('+size(last.bytes)+') y verificará su integridad y firma. Windows te pedirá confirmar la instalación del controlador y el servicio.\n\nUtiliza una red privada de confianza. La aplicación de Android se instala desde Google Play.','Descargar e instalar'],
   remove:['Desinstalar spacedesk','Guarda tu trabajo en el otro monitor y desconecta el visor. Windows quitará el controlador y el servicio de este PC.\n\nEnlace, tus archivos y las apps del teléfono se conservan.','Desinstalar'],
   extend:['Extender el escritorio','Windows aplicará el modo Extender a las pantallas conectadas. Si el teléfono aún no aparece en Windows, conéctalo primero desde el visor.','Extender']
  }
  const [title,body,label]=choices[op]
  el('sdTitle').textContent=title;el('sdQuestion').textContent=body
  el('sdAccept').textContent=label;el('sdAccept').className=op==='remove'?'danger':'primary'
  dialog.returnValue='cancel'
  dialog.onclose=()=>{if(dialog.returnValue==='ok')act(op)}
  dialog.showModal()
 }
 el('deskTab').onclick=el('sdSetup').onclick=()=>panel(true)
 el('classicTab').onclick=el('sdFiles').onclick=()=>panel(false)
 el('sdWifi').onclick=()=>mode(false)
 el('sdCable').onclick=()=>mode(true)
 el('sdRefresh').onclick=()=>{el('sdError').textContent='';refresh()}
 el('sdInstall').onclick=()=>confirmOp('install')
 el('sdRemove').onclick=()=>last?.system.CanRemove?confirmOp('remove'):act('apps')
 el('sdExtend').onclick=()=>confirmOp('extend')
 for(const [id,op] of Object.entries({sdConsole:'console',sdPlay:'play',sdSite:'website',sdSettings:'settings',sdCancel:'cancel'}))el(id).onclick=()=>act(op)
 window.addEventListener('focus',()=>{if(!el('desk').hidden&&!pending)refresh()})
 window.addEventListener('pagehide',()=>{sequence++;clearTimeout(timer)})
})()
