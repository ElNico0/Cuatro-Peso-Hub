'use strict'
let release={Phase:'idle',Version:'1.0.2',Repo:'',Auto:false}, updateTimer, sequence=0
const vlabel=v=>v==='1.0.0'?'v1.0':'v'+v
const busyUpdate=()=>['checking','downloading','extracting','closing'].includes(release.Phase)
function markUpdate(){
 const el=$('#extra [data-go="settings"]')
 if(el)el.classList.toggle('hasUpdate',['available','ready'].includes(release.Phase))
 $('#version').textContent=vlabel(release.Version)
}
function updatePanel(){
 const {Version,Phase,Tag,Message,Repo,Bytes,Size,Auto}=release
 const available=Phase==='available',ready=Phase==='ready',busy=busyUpdate()
 const pct=Math.min(100,Math.floor(100*Bytes/Math.max(Size,1)))
 const mb=v=>(v/1048576).toFixed(1).replace('.',',')+' MB'
 const status={
  idle:'Se descargarán solo los archivos modificados.',
  checking:'Buscando cambios y comparando archivos…',
  available:Tag+' disponible · '+release.Count+' archivos · '+mb(Size),
  downloading:'Descargando '+Tag+' · '+mb(Bytes)+' de '+mb(Size)+' · '+pct+' %',
  extracting:'Comprobando los archivos descargados…',
  ready:Tag+' verificada y lista para instalar.',
  current:'Ya tienes la última versión disponible.',
  closing:'Cierra la ventana si el Hub no se reinicia automáticamente.',
  error:Message
 }[Phase]
 let control=''
 if(ready)control=btn('update-confirm',Tag,'rotate-ccw','Instalar y reiniciar','primary')+btn('update-discard','','','Descartar')
 else if(available)control=btn('update-download',Tag,'package-plus','Descargar '+Tag,'primary')+btn('update-check','','refresh-cw','','secondary','Buscar de nuevo')
 else if(!busy)control=btn('update-check','','refresh-cw','Buscar actualizaciones','primary')
 else if(Phase!=='closing')control=btn('update-cancel','','x','Cancelar')
 return '<section class="panel releaseCard" id="releases"><div class="releaseHeader"><h2>'+icon('refresh-cw')+'Actualizaciones</h2><span>'+esc(vlabel(Version))+'</span></div>'+
 '<div class="releaseLine"><div><strong>Cuatro Peso Hub</strong><small>'+esc(Repo)+'</small></div><div class="actions">'+control+'</div></div>'+
 '<div class="releaseMsg '+Phase+'" role="status">'+icon(Phase==='error'?'triangle-alert':busy?'refresh-cw':Phase==='idle'?'info':'circle-check')+'<span>'+esc(status)+'</span></div>'+
 (Phase==='downloading'?'<progress aria-label="Descarga del Hub" max="100" value="'+pct+'"></progress>':'')+
 '<label class="setting" for="autoHub"><div>Buscar al iniciar<small>Solo te avisará. Tú decides cuándo descargar e instalar.</small></div><input id="autoHub" type="checkbox" '+(Auto?'checked ':'')+(busy?'disabled':'')+'></label></section>'
}
async function syncUpdate(action='update-state',id='',auto=false){
 const turn=++sequence
 clearTimeout(updateTimer)
 const data=await request(action,id,{Auto:auto})
 if(turn!==sequence)return
 const before=release.Phase
 release=data
 const panel=$('#releases')
 if(panel){
  const focus=panel.contains(document.activeElement)?document.activeElement:null
  panel.outerHTML=updatePanel()
  if(focus?.id==='autoHub')$('#autoHub')?.focus({preventScroll:true})
  else if(focus?.dataset.do)$('#releases [data-do="'+focus.dataset.do+'"]')?.focus({preventScroll:true})
 }
 markUpdate()
 if(!panel&&!modal.open&&before!==data.Phase){
  if(data.Phase==='available')notice('Hub '+data.Tag+' disponible en Ajustes')
  if(data.Phase==='ready')notice('Actualización lista en Ajustes')
 }
 if(busyUpdate()&&data.Phase!=='closing')updateTimer=setTimeout(()=>syncUpdate().catch(e=>notice(e.message)),500)
}
async function startUpdates(){
 try{
  await syncUpdate()
  if(release.Auto&&release.Phase==='idle')await syncUpdate('update-check')
 }catch(e){notice(e.message)}
}
async function updateAction(action,id){
 if(action==='update-confirm'){
  popup('¿Instalar '+id+' y reiniciar?', '<p>Guarda tus cambios y espera a que terminen las conversiones. Se cerrarán las pestañas abiertas.</p><p>Solo se aplicarán los cambios. No se conservará una copia anterior. Tus favoritos, preferencias y proyectos adicionales se conservarán.</p><div class="path">'+esc(release.Repo)+'</div><div class="actions">'+btn('close','','','Cancelar')+btn('update-install',id,'rotate-ccw','Instalar y reiniciar','primary')+'</div>')
  return
 }
 await syncUpdate(action,id)
 if(action==='update-install'&&release.Phase==='closing'){modal.close();window.close()}
}
document.addEventListener('change',e=>{
 if(e.target.id==='autoHub')syncUpdate('update-config','',e.target.checked).catch(err=>{e.target.checked=!e.target.checked;notice(err.message)})
})
