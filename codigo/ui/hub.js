'use strict'
const $=s=>document.querySelector(s)
const modal=$('#modal'), content=$('#content'), search=$('#search')
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
const icon=name=>'<svg aria-hidden="true"><use href="icons.svg#'+name+'"/></svg>'
const pages={home:['Inicio','house'],all:['Biblioteca','library-big'],favorites:['Favoritos','star'],recent:['Recientes','history'],dev:['Desarrollo','code-xml'],settings:['Ajustes','settings']}
const symbols=['audio-lines','layers','message-square-text','app-window','music','image','video','wrench','gamepad-2','code-xml','brush','box','puzzle','type','notebook-pen','sparkles']
const colors=['#b79aff','#82c9ff','#68e2b1','#ffa388','#ef95dd']
let state,page='home',slide=0,timer,dialogTimer,sort='default'
const find=id=>state.Apps.find(a=>a.ID===id)
const fav=a=>!!state.Favorites[a.ID]
const recent=a=>state.Recent[a.ID]||0
const byTime=(a,b)=>recent(b)-recent(a)
const symbol=a=>symbols.includes(a.icon)?a.icon:'app-window'
const color=a=>colors[symbols.indexOf(symbol(a))%colors.length]
const badge=a=>'<span class="badge" style="--icon:'+color(a)+'">'+icon(symbol(a))+'</span>'
const btn=(action,id,ico,text='',cls='secondary',title=text)=>'<button type="button" class="'+cls+'" data-do="'+action+'" data-id="'+esc(id)+'" aria-label="'+esc(title)+'" title="'+esc(title)+'">'+(ico?icon(ico):'')+esc(text)+'</button>'
const star=a=>btn('favorite',a.ID,'star','','heart'+(fav(a)?' filled':''),fav(a)?'Quitar de favoritos':'Añadir a favoritos')
const options=(items,value)=>items.map(([k,v])=>'<option value="'+esc(k)+'" '+(value===k?'selected':'')+'>'+esc(v)+'</option>').join('')
const select=(id,list,value)=>'<select id="'+id+'" aria-label="'+({sort:'Orden de la biblioteca',Start:'Página inicial',Layout:'Vista de biblioteca'}[id])+'">'+options(list,value)+'</select>'
const navLink=k=>'<button data-go="'+k+'" title="'+pages[k][0]+'" aria-label="'+pages[k][0]+'" class="'+(page===k&&!search.value?'on':'')+'">'+icon(pages[k][1])+'<span class="label">'+pages[k][0]+'</span>'+(k==='favorites'?'<span class="num">'+state.Apps.filter(fav).length+'</span>':'')+'</button>'
document.querySelectorAll('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))

function notice(msg){
 const el=modal.open?$('#feedback'):$('#toast')
 el.textContent=msg
 if(modal.open){el.hidden=false;clearTimeout(dialogTimer);dialogTimer=setTimeout(()=>el.hidden=true,5000);return}
 el.classList.add('show')
 clearTimeout(timer)
 timer=setTimeout(()=>el.classList.remove('show'),3000)
}
async function request(Action,ID='',extra={}){
 const r=await fetch('api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Action,ID,...extra})})
 if(!r.ok)throw Error('No se pudo conectar con el Hub. Vuelve a abrirlo.')
 const data=await r.json()
 if(data.error)throw Error(data.error)
 if(Action!=='pick'&&!Action.startsWith('update-'))state=data
 return data
}
function navigate(k){
 if(!pages[k])return
 page=k;search.value='';slide=0
 $('main').scrollTop=0
 paint(true)
}
function paint(animate=false){
 document.documentElement.dataset.accent=state.Prefs.Accent
 document.documentElement.classList.toggle('reduce',state.Prefs.Reduce)
 $('#title').textContent=search.value?'Resultados':pages[page][0]
 $('#nav').innerHTML=['home','all','favorites','recent'].map(navLink).join('')
 $('#extra').innerHTML=['dev','settings'].map(navLink).join('')
 const links=[...state.Apps].sort(byTime).slice(0,9)
 $('#shortcuts').innerHTML=links.length?'<h3>Acceso rápido</h3>'+links.map(a=>'<button data-do="launch" title="'+esc(a.name)+'" data-id="'+esc(a.ID)+'">'+badge(a)+'<span class="label cut">'+esc(a.name)+'</span></button>').join(''):''
 if(animate){content.classList.remove('animate');void content.offsetHeight;content.classList.add('animate')}
 content.innerHTML=!search.value&&page==='settings'?settings():!search.value&&page==='dev'?dev():library()
 markUpdate()
}
function featured(){
 const apps=state.Apps.filter(a=>a.Banner).slice(0,9)
 if(!apps.length)return ''
 slide=(slide+apps.length)%apps.length
 const a=apps[slide]
 return '<section class="hero" aria-label="Aplicación destacada">'+
 '<img class="back" alt="" src="'+esc(a.Banner)+'"><div class="copy"><span class="tag">'+icon('sparkles')+'Destacada</span><h2>'+esc(a.name)+'</h2><p>'+esc(a.description)+'</p>'+
 '<div class="actions">'+btn('launch',a.ID,'play','Abrir aplicación','primary')+btn('info',a.ID,'info','Detalles','ghost')+'</div></div>'+
 (apps.length>1?'<div class="arrows"><div class="dots">'+apps.map((app,i)=>'<button aria-label="'+esc(app.name)+'" data-do="slide" data-id="'+i+'" class="'+(i===slide?'active':'')+'"></button>').join('')+'</div>'+btn('prev','','chevron-left','','','Anterior')+btn('next','','chevron-right','','','Siguiente')+'</div>':'')+'</section>'
}
function card(a){
 const id=esc(a.ID),name=esc(a.name)
 const action=a.Ready?'launch':'edit'
 const subtitle=!a.Ready?'Archivo no encontrado':!search.value&&page==='recent'?new Date(recent(a)).toLocaleString('es-CL',{dateStyle:'medium',timeStyle:'short'}):a.category
 return '<article class="card" style="--icon:'+color(a)+'">'+
 '<button class="cover" data-do="'+action+'" data-id="'+id+'" aria-label="Abrir '+name+'">'+(a.Cover?'<img src="'+esc(a.Cover)+'" loading="lazy" alt="">':icon(symbol(a)))+'</button>'+star(a)+
 '<div class="cardBody"><div class="identity">'+badge(a)+'<div><h3 class="cut" title="'+name+'">'+name+'</h3><p class="cut">'+esc(subtitle)+'</p></div></div>'+
 '<div class="row"><button class="open" data-do="'+action+'" data-id="'+id+'" aria-label="Abrir '+name+'">'+(a.Ready?'Abrir':'Reubicar')+icon(a.Ready?'arrow-up-right':'folder-open')+'</button>'+btn('info',a.ID,'ellipsis','','iconBtn','Opciones de '+a.name)+'</div></div></article>'
}
function reports(){
 return [...(state.Warnings||[]),...(state.Changes||[])].map(m=>'<div class="warn">'+esc(m)+'</div>').join('')
}
function library(){
 const mode=search.value?'search':page
 let apps=[...state.Apps]
 if(mode==='search')apps=apps.filter(a=>norm([a.name,a.category,a.description].join(' ')).includes(norm(search.value.trim())))
 if(mode==='favorites')apps=apps.filter(fav)
 if(mode==='recent')apps=apps.filter(recent).sort(byTime)
 const home=mode==='home'
 if(!home&&mode!=='recent'){
  if(sort==='name')apps.sort((a,b)=>a.name.localeCompare(b.name,'es'))
  if(sort==='recent')apps.sort(byTime)
 }
 const toggle='<div class="toggle">'+['grid','list'].map(v=>btn('layout',v,v==='grid'?'layout-grid':'list','',state.Prefs.Layout===v?'on':'',v==='grid'?'Ver tarjetas':'Ver lista')).join('')+'</div>'
 let list='<div class="grid '+state.Prefs.Layout+'">'+apps.map(card).join('')+'</div>'
 if(!apps.length){
  const msg={recent:'Abre una aplicación para verla aquí.',favorites:'Pulsa la estrella de una aplicación para guardarla aquí.',search:'Prueba con otro nombre, categoría o formato.'}
  list='<div class="empty">'+icon(mode==='search'?'search':pages[page][1])+'<h2>'+(mode==='search'?'Sin resultados':'Sin aplicaciones')+'</h2><p>'+(msg[mode]||'Añade un programa local para empezar.')+'</p>'+btn('add','','plus','Añadir app','primary')+'</div>'
 }
 const label={home:'Mi biblioteca',all:'Todas las aplicaciones',recent:'Últimas aperturas',favorites:'Mis favoritos',search:'Aplicaciones'}
 return (home?featured():'')+(home||mode==='all'?reports():'')+
 '<div class="heading '+(home?'':'top')+'"><h2>'+label[mode]+'</h2><span class="count">'+apps.length+'</span><span class="spacer"></span>'+
 (!home&&mode!=='recent'?select('sort',[['default','Orden original'],['name','Nombre A–Z'],['recent','Uso reciente']],sort):'')+
 (mode==='recent'&&apps.length?btn('clear','','trash-2','Borrar historial','subtle'):'')+
 btn('scan','','refresh-cw','','iconBtn','Actualizar biblioteca')+toggle+'</div>'+list
}
function settings(){
 const p=state.Prefs
 const setting=(title,sub,control)=>'<div class="setting"><div>'+title+'<small>'+sub+'</small></div>'+control+'</div>'
 const accents=[['violet','Violeta','#8059ef'],['blue','Azul','#307cfc'],['mint','Menta','#10a086'],['pink','Rosa','#d8468d']]
 return updatePanel()+'<section class="panel"><h2>'+icon('palette')+'Apariencia</h2>'+
 setting('Color de acento','Personaliza los controles del tema oscuro.','<div class="colors">'+accents.map(([k,title,c])=>'<button style="--color:'+c+'" aria-label="'+title+'" title="'+title+'" class="'+(p.Accent===k?'on':'')+'" data-do="accent" data-id="'+k+'">'+(p.Accent===k?icon('check'):'')+'</button>').join('')+'</div>')+
 setting('Reducir animaciones','El Hub también respeta las preferencias del sistema.','<input type="checkbox" id="Reduce" aria-label="Reducir animaciones" '+(p.Reduce?'checked':'')+'>')+
 setting('Vista de biblioteca','Se aplica a todas las colecciones.',select('Layout',[['grid','Tarjetas'],['list','Lista']],p.Layout))+'</section>'+
 '<section class="panel"><h2>'+icon('settings')+'Preferencias</h2>'+
 setting('Al iniciar','Elige qué sección quieres ver al abrir el Hub.',select('Start',['home','all','favorites','recent'].map(k=>[k,pages[k][0]]),p.Start))+
 setting('Historial local','Borra las últimas aperturas y conserva tus favoritos.',btn('clear','','trash-2','Borrar historial'))+
 setting('Actualizar biblioteca','Vuelve a leer las carpetas de aplicaciones y sus versiones.',btn('scan','','refresh-cw','Actualizar'))+'</section>'+reports()+
 '<section class="panel"><h2>'+icon('info')+'Cuatro Peso Hub</h2><p>Los ajustes y accesos se guardan en tu perfil de Windows. Las herramientas incluidas se abren en pestañas internas. Los accesos externos que agregues se abren con Windows.</p>'+btn('folder','@docs','book-open','Guía de uso')+'</section>'
}
function dev(){
 return '<section class="panel"><h2>'+icon('code-xml')+'Crear una aplicación</h2><p>Empieza con un contador de texto funcional. El Hub creará una carpeta en <code>apps</code> con una página HTML editable y su archivo de configuración. Cambia la página para convertirla en tu propio programa.</p>'+btn('new','','plus','Crear proyecto','primary')+'</section>'+
 '<section class="panel"><h2>'+icon('folder-open')+'Integrar o actualizar programas</h2><p>Coloca una carpeta con <code>app.json</code> y un archivo HTML o EXE dentro de <code>apps</code>. Para actualizarla, cierra la herramienta, respalda su carpeta y reemplaza los archivos. Cambia la versión y pulsa Actualizar biblioteca.</p><div class="actions">'+btn('folder','@apps','folder-open','Abrir carpeta apps')+btn('scan','','refresh-cw','Actualizar biblioteca')+'</div></section>'+reports()+
 '<section class="panel"><h2>'+icon('terminal')+'Código abierto</h2><p>El código del Hub y la plantilla tienen licencia MIT. Edita la interfaz en <code>codigo/ui</code> y usa el script de compilación para generar tu versión de Windows.</p><div class="actions">'+btn('folder','@code','code-xml','Ver código fuente')+btn('folder','@docs','book-open','Guía de desarrollo')+'</div></section>'
}
function popup(title,body){
 modal.innerHTML='<div class="row"><h2 id="modalTitle">'+esc(title)+'</h2><span class="spacer"></span>'+btn('close','','x','','iconBtn','Cerrar')+'</div>'+body+'<div class="warn" id="feedback" role="alert" hidden></div>'
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
function details(a){
 popup(a.name,'<div class="details"><span>'+esc(a.category)+'</span><span>'+(a.External?'Acceso externo':'v'+esc(a.version))+'</span><span>'+(a.Internal?'Integrada':a.entry.toLowerCase().endsWith('.exe')?'Windows':'HTML')+'</span></div><p>'+esc(a.description||'Aplicación añadida a tu biblioteca.')+'</p><div class="path">'+esc(a.Internal?'Cuatro Peso Hub':a.External?a.entry:'apps/'+a.ID+'/'+a.entry)+'</div>'+
 '<div class="actions">'+(a.Ready?btn('launch',a.ID,'play','Abrir','primary')+btn('folder',a.ID,'folder-open','Carpeta'):'')+btn('favorite',a.ID,'star',fav(a)?'Quitar de favoritos':'Favorito')+'</div>'+
 (a.External?'<br><div class="actions">'+btn('edit',a.ID,'pen-line','Editar')+btn('remove',a.ID,'trash-2','Quitar acceso','danger')+'</div>':''))
}
function editor(project,a){
 popup(project?'Crear proyecto':a?'Editar acceso':'Añadir aplicación',
 '<p>'+(project?'Se creará un contador de texto para que lo uses como punto de partida.':'Elige un programa de confianza. El archivo se queda en su ubicación original.')+'</p>'+
 '<form id="editor" data-kind="'+(project?'project':'link')+'" data-id="'+esc(a?.ID)+'">'+
 (project?'':'<label>Programa o página local<div class="actions" style="flex-wrap:nowrap"><input name="entry" maxlength="2048" placeholder="Ruta al archivo .exe o .html" required value="'+esc(a?.entry)+'">'+btn('pick','','folder-open','Buscar')+'</div></label>')+
 '<label>Nombre<input name="name" required maxlength="60" placeholder="Mi herramienta" value="'+esc(a?.name)+'"></label>'+
 (project?'<label>Identificador de la carpeta<input name="slug" required maxlength="64" placeholder="mi-herramienta" pattern="[a-zA-Z0-9][a-zA-Z0-9_\\-]{0,63}"></label>':'')+
 '<div class="actions"><label style="flex:1">Categoría<input name="category" maxlength="28" placeholder="Personal" value="'+esc(a?.category)+'"></label><label>Icono<select name="icon">'+options(symbols.map((k,i)=>[k,['Audio','Capas','Diálogo','Aplicación','Música','Imagen','Video','Herramientas','Juegos','Código','Pincel','Caja','Puzle','Texto','Notas'][i]]),a?.icon||(project?'type':'app-window'))+'</select></label></div>'+
 '<label>Descripción opcional<textarea name="description" maxlength="240" rows="2">'+esc(a?.description)+'</textarea></label>'+
 '<div class="actions">'+btn('close','','','Cancelar')+'<span class="spacer"></span><button class="primary" type="submit">'+(project?'Crear proyecto':a?'Guardar cambios':'Añadir a biblioteca')+'</button></div></form>')
 const f=$('#editor')
 if(project){
  const field=f.elements.slug
  field.oninput=()=>field.dataset.manual='1'
  f.elements.name.oninput=()=>{if(!field.dataset.manual)field.value=norm(f.elements.name.value).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
 }
 f.querySelector('input').focus()
 f.onsubmit=async e=>{
  e.preventDefault()
  const data=Object.fromEntries(new FormData(f))
  const id=project?data.slug:f.dataset.id
  try{
   f.querySelector('[type=submit]').disabled=true
   await request(f.dataset.kind,id,{Item:data})
   modal.close();navigate('all')
   if(project)popup('Proyecto creado','<p>Abre la carpeta y edita index.html para personalizar la herramienta. Puedes abrirla desde tu biblioteca.</p><div class="actions">'+btn('folder',id,'folder-open','Abrir carpeta')+btn('launch',id,'play','Probar','primary')+'</div>')
   else notice('Biblioteca guardada')
  }catch(err){notice(err.message)}
  finally{f.querySelector('[type=submit]').disabled=false}
 }
}
async function prefs(delta){
 await request('preferences','',{Prefs:{...state.Prefs,...delta}})
 paint()
}
async function handle(action,id){
 if(action.startsWith('update-'))return updateAction(action,id)
 const a=find(id)
 switch(action){
 case 'launch':
  if(a&&!a.Ready)return editor(false,a)
  await request('launch',id);modal.close();paint();if(a.Internal)openTool(id);else notice('Abriendo '+a.name);break
 case 'folder':await request('folder',id);break
 case 'favorite':await request('favorite',id);paint();if(modal.open)details(find(id));break
 case 'scan':
  await request('scan');paint();notice(state.Warnings?.length?'Revisa los avisos de la biblioteca':'Biblioteca actualizada · '+state.Apps.length+' aplicaciones');break
 case 'info':details(a);break
 case 'close':modal.close();break
 case 'layout':await prefs({Layout:id});break
 case 'accent':await prefs({Accent:id});break
 case 'prev':case 'next':case 'slide':
  slide=action==='slide'?Number(id):slide+(action==='next'?1:-1)
  $('.hero').outerHTML=featured();break
 case 'add':editor(false);break
 case 'edit':editor(false,a);break
 case 'new':editor(true);break
 case 'pick':{
  const res=await request('pick')
  if(res.path&&$('#editor')){
   const f=$('#editor').elements
   f.entry.value=res.path
   if(!f.name.value)f.name.value=res.path.split(/[\\/]/).pop().replace(/\.[^.]+$/,'').slice(0,60)
  }break
 }
 case 'clear':case 'remove':
  popup(action==='clear'?'¿Borrar historial?':'¿Quitar este acceso?','<p>'+(action==='clear'?'Se borrarán las fechas de apertura de todas las aplicaciones.':'El archivo de '+esc(a.name)+' seguirá en tu equipo.')+'</p><div class="actions">'+btn('close','','','Cancelar')+btn('confirm-'+action,id,'trash-2',action==='clear'?'Borrar historial':'Quitar','danger')+'</div>');break
 case 'confirm-clear':case 'confirm-remove':
  await request(action.slice(8),id);modal.close();paint();notice('Cambios guardados');break
 }
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button')
 if(!b||!state)return
 if(b.dataset.go)return navigate(b.dataset.go)
 if(!b.dataset.do)return
 b.disabled=true
 try{await handle(b.dataset.do,b.dataset.id||'')}
 catch(err){notice(err.message)}
 finally{b.disabled=false}
})
document.addEventListener('change',async e=>{
 const el=e.target
 if(el.id==='sort'){sort=el.value;paint();return}
 if(['Start','Reduce','Layout'].includes(el.id)){
  try{await prefs({[el.id]:el.type==='checkbox'?el.checked:el.value})}catch(err){notice(err.message)}
 }
})
search.oninput=()=>{if(state){$('main').scrollTop=0;paint()}}
document.addEventListener('keydown',e=>{
 if(modal.open||!desk.hidden)return
 if(e.key==='Escape'&&search.value){search.value='';paint()}
 if(e.ctrlKey&&e.key.toLowerCase()==='k'){e.preventDefault();search.focus();search.select()}
})
document.addEventListener('dragover',e=>e.preventDefault())
document.addEventListener('drop',e=>e.preventDefault())
request('state').then(()=>{navigate(pages[state.Prefs.Start]?state.Prefs.Start:'home');startUpdates()}).catch(e=>content.textContent=e.message)

// Keep each tool mounted while switching tabs, including background conversions.
const desk=$('#desk'), mounted=new Map()
let active=''
function libraryView(){
 desk.hidden=true
 $('main').inert=$('aside').inert=false
 active=''
}
$('#backHub').onclick=libraryView
function openTool(id){
 const a=find(id)
 if(!a?.Internal)return
 desk.hidden=false
 $('main').inert=$('aside').inert=true
 if(!mounted.has(id)){
  const frame=document.createElement('iframe')
  frame.title=a.name
  frame.allow='clipboard-write; fullscreen'
  frame.src='tool/'+id+'/'
  frame.onload=()=>{
   const doc=frame.contentDocument
   doc?.addEventListener('keydown',e=>{
    if(e.altKey&&e.key==='ArrowLeft'){e.preventDefault();libraryView()}
   })
  }
  mounted.set(id,frame)
  desk.append(frame)
 }
 active=id
 for(const [k,frame] of mounted)frame.hidden=k!==id
 renderTabs()
 mounted.get(id).focus()
}

function renderTabs(){
 const short={melodia:'Melodia',dialogos:'Diálogos',pixora:'Pixora',subtoma:'Subtoma',remova:'Remova',vocalia:'Vocalia',enlace:'Enlace','cuatro-bot':'Bot · Cinema'}
 $('#tabs').innerHTML=Array.from(mounted,([k,frame])=>{
  const app=find(k),name=esc(frame.title),selected=k===active
  return '<div class="hubTab'+(selected?' selected':'')+'">'+
   '<button class="tabName" data-tab="'+k+'" title="'+name+' · Arrastra para mover" aria-keyshortcuts="Alt+Shift+ArrowLeft Alt+Shift+ArrowRight" aria-pressed="'+selected+'" aria-label="'+name+'">'+
   icon(app?symbol(app):'app-window')+'<span class="cut">'+esc(short[k]||frame.title)+'</span></button>'+
   '<button class="tabClose" data-close-tab="'+k+'" title="Cerrar '+name+'" aria-label="Cerrar '+name+'">'+icon('x')+'</button></div>'
 }).join('')
 $('#tabs .selected')?.scrollIntoView({block:'nearest',inline:'nearest'})
}

// Change the order of the labels only. Moving an iframe would reload its editor.
const stripTabs=$('#tabs')
let drag=null
function moveTab(from,to){
 const entries=[...mounted]
 if(from!==to && to>=0 && to<entries.length){
  entries.splice(to,0,...entries.splice(from,1))
  mounted.clear()
  for(const [key,frame] of entries)mounted.set(key,frame)
 }
 renderTabs()
}
stripTabs.addEventListener('pointerdown',e=>{
 const button=e.target.closest('.tabName')
 if(!button||!e.isPrimary||e.button!==0||mounted.size<2||drag)return
 const nodes=Array.from(stripTabs.children)
 const from=nodes.indexOf(button.parentElement)
 button.setPointerCapture(e.pointerId)
 drag={nodes,from,to:from,button,pointer:e.pointerId,start:e.clientX,moving:false,
       boxes:nodes.map(n=>n.getBoundingClientRect()),gap:parseFloat(getComputedStyle(stripTabs).columnGap)||0}
})
function previewOrder(e){
 const d=drag
 if(!d||d.pointer!==e.pointerId)return
 const dx=e.clientX-d.start
 if(!d.moving && Math.abs(dx)<5)return
 d.moving=true
 const box=d.boxes[d.from]
 const left=Math.max(d.boxes[0].left,Math.min(box.left+dx,d.boxes.at(-1).right-box.width))
 const origin=box.left+box.width/2
 const center=origin+dx
 d.to=d.from
 d.boxes.forEach((b,i)=>{
  if(i<d.from&&center<b.right+d.gap/2)d.to=Math.min(i,d.to)
  if(i>d.from&&center>b.left-d.gap/2)d.to=i
 })
 d.nodes.forEach((node,i)=>{
  node.classList.toggle('moving',i===d.from)
  let shift=0
  if(i===d.from)shift=left-box.left
  else if(i>=d.to&&i<d.from)shift=box.width+d.gap
  else if(i<=d.to&&i>d.from)shift=-box.width-d.gap
  node.style.transform='translateX('+shift+'px)'
 })
}
function finishDrag(commit){
 const d=drag
 if(!d)return
 drag=null
 if(d.button.hasPointerCapture(d.pointer))d.button.releasePointerCapture(d.pointer)
 if(d.moving)moveTab(d.from,commit?d.to:d.from)
}
stripTabs.addEventListener('pointermove',previewOrder)
stripTabs.addEventListener('pointerup',e=>{
 if(drag?.pointer!==e.pointerId)return
 previewOrder(e)
 finishDrag(true)
})
for(const type of ['pointercancel','lostpointercapture']){
 stripTabs.addEventListener(type,e=>{if(e.pointerId===drag?.pointer)finishDrag(false)})
}
window.addEventListener('blur',()=>finishDrag(false))
window.addEventListener('resize',()=>finishDrag(false))
document.addEventListener('keydown',e=>{
 if(drag&&e.key==='Escape'){finishDrag(false);return}
 const key=e.target.closest?.('[data-tab]')?.dataset.tab
 if(!key||drag||!e.altKey||!e.shiftKey||!['ArrowLeft','ArrowRight'].includes(e.key))return
 e.preventDefault()
 const from=[...mounted.keys()].indexOf(key)
 moveTab(from,from+(e.key==='ArrowLeft'?-1:1))
 stripTabs.querySelector('[data-tab="'+key+'"]').focus()
})

function closeTabs(id=null){
 if(modal.open||!mounted.size||(id!==null&&!mounted.has(id)))return
 const ids=[...mounted.keys()]
 const index=ids.indexOf(id)
 for(const key of id===null?ids:[id]){
  mounted.get(key).remove()
  mounted.delete(key)
 }
 if(!mounted.size){
  stripTabs.replaceChildren()
  libraryView()
  search.focus({preventScroll:true})
 }else if(id===active){
  openTool(ids[index+1]||ids[index-1])
 }else{
  renderTabs()
  mounted.get(active)?.focus()
 }
}
stripTabs.onclick=e=>{
 const button=e.target.closest('button')
 if(button?.dataset.closeTab)closeTabs(button.dataset.closeTab)
 else if(button?.dataset.tab)openTool(button.dataset.tab)
}
$('#closeAll').onclick=()=>{
 if(modal.open||!mounted.size)return
 popup('¿Cerrar todas las pestañas?','<p>Volverás a la biblioteca. Se perderán los cambios sin guardar y se detendrán las tareas en curso.</p><div class="actions">'+btn('close','','','Cancelar')+'<button class="danger" id="discard">Cerrar todas</button></div>')
 $('#discard').onclick=()=>{modal.close();closeTabs()}
}
window.addEventListener('message',e=>{
 if(e.origin!==location.origin||e.source!==mounted.get(active)?.contentWindow)return
 if(e.data==='library')libraryView()
})
