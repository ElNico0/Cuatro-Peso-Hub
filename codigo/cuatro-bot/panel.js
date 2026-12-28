'use strict'
const el=id=>document.getElementById(id)
let film=false,lastStatus=null
const txt=(id,v)=>el(id).textContent=v
const make=(type,text='',cls='')=>{const e=document.createElement(type);e.textContent=text;e.className=cls;return e}
const clock=s=>{s=Math.max(0,Math.floor(s||0));return (s>=3600?Math.floor(s/3600)+':':'')+String(Math.floor(s/60)%60).padStart(s>=3600?2:1,'0')+':'+String(s%60).padStart(2,'0')}
const messages={idle:'Apagado',starting:'Iniciando…',online:'En línea',stopping:'Cerrando…',offline:'Sin conexión'}
const prefs={},cache={}
let frozen=false,latest=0,clearTime=0,toastTimer,timer,selected,players=[],busy=false,dirty=false,knownConfig=''
txt('brand',document.title)
el('back').onclick=()=>parent.postMessage('library',location.origin)
function setView(showFilm){
 film=showFilm
 document.body.classList.toggle('film',film)
 el('botTab').setAttribute('aria-pressed',String(!film))
 el('cinemaTab').setAttribute('aria-pressed',String(film))
 txt('title',film?'Cuatro Peso Cinema':'Bot de Discord')
 txt('label',film?'CUATRO PESO / SALA':'CUATRO PESO / DISCORD')
 txt('metric',film?'Espectadores':'En cola')
 if(lastStatus)render(lastStatus)
 else txt('start',film?'Encender Cinema':'Encender bot')
}
el('botTab').onclick=()=>setView(false)
el('cinemaTab').onclick=()=>setView(true)
document.querySelector('.link-switch').onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return
 e.preventDefault()
 setView(e.key==='Home'?false:e.key==='End'?true:!film)
 el(film?'cinemaTab':'botTab').focus()
}
function toast(m){txt('toast',m);el('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el('toast').hidden=true,6000)}
function mark(){dirty=true;txt('saved','Sin guardar')}
function toggles(container,obj){
 for(const [id,title] of Object.entries(obj)){
  const label=make('label',title,'line')
  const input=make('input');input.type='checkbox';input.checked=true;input.id='set-'+id;input.onchange=mark
  prefs[id]=input;label.append(input);el(container).append(label)
 }
}
toggles('modules',{music:'Música',ai:'Inteligencia artificial',riot:'Rangos de Riot',cinema:'Comandos de Cinema'})
toggles('commands',Object.fromEntries(['p','pause','resume','skip','stop','queue','leave','cine','ia','buscar','img','edit','lolrank'].map(k=>[k,k==='p'?'p / play':k])))
toggles('options',{auto:'Actualizar yt-dlp al iniciar el bot',alerts:'Mostrar avisos de errores'})
el('prefix').oninput=mark
el('save').onclick=()=>{
 const prefix=el('prefix').value
 if(!/^[!#$%&*+?.~_-]{1,4}$/.test(prefix))return toast('Usa entre 1 y 4 símbolos de este grupo  ! # $ % & * + ? . ~ _ -')
 const config={prefix}
 for(const [k,x] of Object.entries(prefs))config[k]=x.checked
 act('config',{config})
}
function list(id,items,empty,draw){
 const key=JSON.stringify([items,empty])
 if(cache[id]===key)return
 cache[id]=key
 const target=el(id),offset=target.scrollTop
 target.replaceChildren(...(items.length?items.map(draw):[make('p',empty,'empty')]))
 target.scrollTop=offset
}
function item(title,sub){
 const row=make('div','','line item'),body=make('div','','grow')
 body.append(make('strong',title),make('p',sub));row.append(body);return row
}
function player(action,key=''){
 if(selected)act('player',{guild:selected.guild,current:selected.key,key,action})
}
function music(stats,active,prefix){
 players=stats.players||[]
 const current=el('guild').value
 list('guild',players.map(p=>[p.guild,p.name]),'',([id,name])=>new Option(name,id))
 if(players.some(p=>p.guild===current))el('guild').value=current
 el('guild').hidden=players.length<2
 selected=players.find(p=>p.guild===el('guild').value)||players[0]
 const t=selected||{},paused=['paused','autopaused'].includes(t.status)
 txt('track',t.title||'Sin reproducción')
 txt('artist',t.name?[t.artist,t.name].filter(Boolean).join(' · '):active&&stats.supported===false?'Este index.js no expone la cola compatible.':'Añade una canción en Discord con '+prefix+'p.')
 const seconds=/^\d+(?::\d+){1,2}$/.test(t.duration)?t.duration.split(':').reduce((n,x)=>n*60+Number(x),0):0
 el('played').value=seconds?100*t.elapsed/seconds:0
 txt('elapsed',clock(t.elapsed));txt('duration',t.duration||'0:00')
 document.querySelector('.sound').classList.toggle('live',!!t.key&&!paused)
 txt('play',paused?'Reanudar':'Pausar')
 el('play').onclick=()=>player(paused?'resume':'pause')
 for(const k of ['play','skip','end'])el(k).disabled=!t.key
 el('clear').disabled=!t.count
 txt('qlabel','Cola de canciones · '+(t.count||0))
 list('queue',t.queue||[],'La cola está vacía.',(q,i)=>{
  const row=item((i+1)+'. '+q.title,q.duration||'')
  for(const [action,text,hint] of [['up','↑','Subir'],['remove','×','Quitar']]){
   const b=make('button',text);b.title=hint;b.setAttribute('aria-label',hint+' '+q.title)
   b.disabled=action==='up'&&!i;b.onclick=()=>player(action,q.key);row.append(b)
  }
  return row
 })
}
el('guild').onchange=()=>music({players},true,el('prefix').value)
el('skip').onclick=()=>player('skip');el('end').onclick=()=>player('stop');el('clear').onclick=()=>player('clear')
function hint(){
 txt('hint',({auto:'Prueba AMD y NVIDIA. Si ninguna responde, usa la CPU.',amd:'AMF con escalado VPP o decodificación D3D11VA.',nvidia:'NVENC con escalado CUDA cuando sea compatible.',cpu:'x264 usa los núcleos disponibles del procesador.'})[el('mode').value])
}
el('mode').onchange=hint;hint()
function confirmAction(title,detail,ok,fn){
 txt('askTitle',title);txt('askText',detail);txt('confirm',ok)
 el('dismiss').onclick=()=>el('ask').close()
 el('confirm').onclick=()=>{el('ask').close();fn()}
 el('ask').showModal()
}
function hostChange(action,user=''){
 const guild=el('hostGuild').value
 if(!guild)return
 const apply=()=>act('hosts',{guild,user,action})
 if(action==='restrict')return confirmAction('Limitar los controles','Si no queda un anfitrión en el canal de voz, la sala actual se cerrará. Los demás miembros podrán seguir entrando como espectadores.','Limitar',apply)
 if(action==='remove')return confirmAction('Quitar anfitrión','Se quitará el permiso de '+user+' en este servidor.','Quitar',apply)
 apply()
}
el('hostGuild').onchange=()=>{el('hostUser').value='';render(lastStatus)}
el('restrict').onchange=()=>{const yes=el('restrict').checked;el('restrict').checked=!yes;hostChange(yes?'restrict':'open')}
el('addHost').onclick=()=>{
 const raw=el('hostUser').value.trim(),match=/^(?:<@!?(\d{16,22})>|(\d{16,22}))$/.exec(raw)
 if(!match)return toast('Escribe un ID de usuario de Discord válido.')
 hostChange('add',match[1]||match[2])
}
el('hostUser').onkeydown=e=>{if(e.key==='Enter')el('addHost').click()}
function renderHosts(stats){
 const groups=stats.guilds||[],old=el('hostGuild').value
 el('hostForm').hidden=!groups.length
 el('hostHelp').hidden=!!groups.length
 if(!groups.length){txt('hostsCount',0);return}
 list('hostGuild',groups.map(g=>[g.id,g.name]),'',([id,name])=>new Option(name,id))
 if(groups.some(g=>g.id===old))el('hostGuild').value=old
 const g=groups.find(g=>g.id===el('hostGuild').value)||groups[0]
 txt('hostsCount',g.hosts.length)
 el('restrict').checked=g.restricted
 txt('policy',g.restricted?'Los demás miembros del canal pueden ver la película.':'Cualquier miembro del canal puede abrir y controlar la sala.')
 list('hostList',g.hosts,'Sin anfitriones',h=>{
  const row=item(h.name||h.id,(h.name?h.id+' · ':'')+(h.fixed?'Fijo':'Anfitrión'))
  if(!h.fixed){const b=make('button','Quitar');b.onclick=()=>hostChange('remove',h.id);row.append(b)}
  return row
 })
}
el('connect').onclick=()=>confirmAction('Conectar OneDrive','Se abrirá Microsoft para autorizar a rclone a leer y escribir archivos. Cinema usará la carpeta Cuatro Peso Cinema. Si ya hay una cuenta, la nueva la reemplazará en este equipo.','Abrir Microsoft',()=>act('drive',{action:'connect'}))
el('sync').onclick=()=>act('drive',{action:'sync'})
function renderDrive(d){
 const drive=d.drive||{},saved=new Set((drive.items||[]).map(x=>x.id))
 const gb=b=>(b/1073741824).toLocaleString('es-CL',{maximumFractionDigits:1})+' GiB'
 txt('cloudState',drive.busy?'En curso':drive.configured?'Vinculada':'Sin vincular')
 el('cloudState').classList.toggle('on',!!drive.configured)
 txt('connect',drive.configured?'Volver a conectar':'Conectar OneDrive')
 el('connect').disabled=!!drive.busy;el('sync').disabled=!!drive.busy||!drive.configured
 const quota=drive.free!=null?' '+gb(drive.free)+' libres'+(drive.total?' de '+gb(drive.total):'')+'.':''
 txt('driveInfo',(!drive.installed?'Falta rclone.exe. Colócalo en la carpeta cine de tu bot o instala rclone y vuelve a abrir el gestor.':drive.message||(drive.configured?'Sincroniza para comprobar la cuenta.':'Vincula tu cuenta de Microsoft para guardar y ver videos desde OneDrive.'))+quota)
 el('driveList').hidden=!drive.configured
 list('driveList',drive.items||[],'Aún no hay videos sincronizados.',x=>item(x.title,'OneDrive · '+clock(x.duration)))
 const items=(d.catalog||[]).map(x=>({...x,stored:saved.has(x.id),upload:drive.configured&&!drive.busy&&!!drive.installed}))
 list('catalog',items,'Añade tu primer video para verlo aquí.',v=>{
  const row=item(v.title,[clock(v.duration),...v.profiles.map(x=>x+'p')].join(' · '))
  if(v.stored)row.append(make('span','En OneDrive','badge on'))
  else if(v.upload){
   const b=make('button','Subir a OneDrive')
   b.onclick=()=>confirmAction('Subir película','Se subirá «'+v.title+'» a tu OneDrive. El archivo local se conservará.','Subir',()=>act('drive',{action:'upload',id:v.id}))
   row.append(b)
  }
  return row
 })
}
function cinema(s,d,stats,prefix){
 const url=/^https:\/\/[a-z0-9.-]+$/i.test(s.URL)?s.URL:''
 if(el('url').value!==url)el('url').value=url
 el('copy').disabled=!url
 txt('cloudLabel',url&&!url.endsWith('.trycloudflare.com')?'DIRECCIÓN DEL GRUPO':'ENLACE DE CLOUDFLARE')
 txt('cineCmd',prefix+'cine')
 txt('cineHelp',d.config&&(!d.config.cinema||!d.config.cine)?'Activa el comando cine en el panel del bot.':s.Cinema==='online'?'Sala disponible desde Discord. El enlace del servicio no contiene el pase personal.':'Encender Cinema también inicia el bot si está apagado.')
 const j=d.job||{}
 el('job').hidden=!j.title;el('cancel').hidden=!j.busy;el('prepare').disabled=!!j.busy||!s.Admin
 txt('filename',j.title||'');txt('percent',(j.percent||0)+' %');el('bar').value=j.percent||0
 txt('step',[j.phase,j.engine,j.speed].filter(Boolean).join(' · '))
 txt('total',(d.catalog||[]).length)
 if(s.Admin){renderHosts(stats);renderDrive(d)}
 list('rooms',stats.rooms||[],'Aún no hay salas abiertas.',r=>item(r.name+' · '+r.count+' en sala',(r.title||'Sin película')+' · '+clock(r.position)+(r.playing?' ▶':' Ⅱ')+' · '+r.queued+' en cola'))
}
function logs(d){
 const rows=d.logs||[],last=rows.filter(x=>x.level==='error').at(-1)
 if(last&&last.at>latest&&d.config?.alerts&&Date.now()-last.at<8000)toast(last.message)
 latest=Math.max(latest,last?.at||0)
 const host=rows.at(-1)
 if(host&&host.at>Date.now()-6000&&host.id!==cache.ack&&/^(Anfitrión (agregado|eliminado)|Solo los anfitriones|Todos los miembros)/.test(host.message)){
  cache.ack=host.id
  if(host.message==='Anfitrión agregado.')el('hostUser').value=''
  txt('notice',host.message)
 }
 if(frozen)return
 const box=el('log'),end=box.scrollHeight-box.scrollTop-box.clientHeight<22
 list('log',rows.filter(r=>r.at>clearTime),'Esperando eventos…',r=>{
  const line=make('div','',r.level)
  line.append(make('time',new Date(r.at).toLocaleTimeString('es-CL',{hour12:false})),r.message)
  return line
 })
 if(end)box.scrollTop=box.scrollHeight
}
let activating=false
function kitView(s){
 const active=!!s.Portable,closed=!!s.Locked,direct=!!s.Direct
 const canSwitch=!s.Group&&!direct&&s.Phase==='idle'
 el('portable').hidden=(film&&!closed)||(!active&&!canSwitch)
 el('exportKit').hidden=!(direct&&closed||canSwitch)
 el('unlockKit').hidden=!closed||direct
 el('forgetKit').hidden=!active||closed
 el('forgetKit').disabled=s.Phase!=='idle'||!!s.Details?.job?.busy||!!s.Details?.drive?.busy
 txt('forgetKit',direct?'Olvidar token':'Bloquear y olvidar')
 txt('kitTitle',direct?(closed?'Token de Discord':'Token en uso'):active?'Anfitrión portátil':'Bot integrado')
 txt('kitNote',closed?(direct?'Node.js, Discord y voz ya vienen en el Hub. Solo necesitas el token del bot.':'Puedes usar la frase anterior o insertar un token para usar el motor integrado.'):active?
    'Node.js incluido. '+(s.Coordinated?'Se comprobará el turno en Discord.':'Sin coordinación automática. Usen un solo PC a la vez.'):
    'Estás usando tu instalación anterior. Puedes cambiar al motor incluido sin modificar tus archivos.')
 for(const id of ['ai','riot','ia','buscar','img','edit','lolrank']){
  prefs[id].closest('label').hidden=active
  if(active)prefs[id].checked=false
 }
}
function clearKit(){
 for(const id of ['botToken','kitPass','turnChannel'])el(id).value=''
 el('kitRemember').checked=false
 el('kitCreate').querySelector('details').open=false
}
function openKit(direct){
 clearKit()
 txt('kitError','')
 txt('kitHeading',direct?'Insertar token':'Desbloquear el bot')
 txt('kitBody',direct?'Usa el token de una aplicación de Discord. Quien lo tenga puede controlar el bot. El Hub lo mantiene en memoria durante la sesión.':'Introduce la frase de tu copia anterior.')
 el('kitCreate').hidden=!direct
 el('passLabel').hidden=direct
 el('rememberLabel').hidden=!lastStatus?.CanRemember
 txt('kitGo',direct?(film?'Encender Cinema':'Encender bot'):'Desbloquear')
 el('kitGo').onclick=()=>submitKit(direct?'token':'unlock')
 el('kitDialog').showModal()
 el(direct?'botToken':'kitPass').focus()
}
el('kitDialog').onclose=clearKit
el('kitDialog').oncancel=e=>{if(activating)e.preventDefault()}
el('kitDialog').onkeydown=e=>{if(e.key==='Enter'&&e.target.matches('input:not([type=checkbox])')){e.preventDefault();el('kitGo').click()}}
el('kitDismiss').onclick=()=>el('kitDialog').close()
el('exportKit').onclick=()=>openKit(true)
el('unlockKit').onclick=()=>openKit(false)
el('forgetKit').onclick=()=>confirmAction(lastStatus.Direct?'¿Olvidar el token?':'Bloquear este paquete',lastStatus.Direct?'Se borrará de esta sesión y de tu cuenta de Windows. Podrás insertar otro token cuando quieras.':'Se quitará la activación de este usuario de Windows.',lastStatus.Direct?'Olvidar':'Bloquear',()=>submitKit('forget'))
async function submitKit(op){
 if(activating||busy)return
 const request={Remember:el('kitRemember').checked}
 if(op==='unlock')request.Password=el('kitPass').value
 if(op==='token'){
  request.Token=el('botToken').value.trim()
  request.Channel=el('turnChannel').value.trim()
  if(!request.Token)return txt('kitError','Pega el token del bot para continuar.')
 }
 activating=true
 el('kitGo').disabled=el('kitDismiss').disabled=true
 txt('kitError','')
 try{
  const task=fetch(op,{method:'POST',headers:{'X-Hub-Bot':op,'Content-Type':'application/json'},body:JSON.stringify(request),cache:'no-store'})
  request.Password=request.Token=''
  const res=await task
  if(!res.ok)throw Error((await res.text()).trim())
  await res.json()
  if(el('kitDialog').open)el('kitDialog').close()
  if(op==='forget')await new Promise(r=>setTimeout(r,350))
  if(op==='token'){
   txt('notice','Preparando el motor incluido y conectando con Discord…')
   el('exportKit').disabled=true
   await act(film?'cinema':'start')
  }else await act()
 }catch(e){
  if(el('kitDialog').open)txt('kitError',e.message)
  else toast(e.message)
 }finally{activating=false;clearTimeout(timer);timer=setTimeout(()=>act(),450);el('kitGo').disabled=el('kitDismiss').disabled=el('exportKit').disabled=false}
}
function render(s){
 kitView(s)
 lastStatus=s
 const d=s.Details||{},stats=d.stats||{},prefix=d.config?.prefix||s.Prefix||'!!'
 const stage=film?s.Cinema:s.Phase,live=stage==='online'
 document.body.classList.toggle('host',!!s.Admin)
 txt('chip',s.Direct?'Motor integrado':s.Portable?'Portátil':s.Group?s.Admin?'Anfitrión del grupo':'Servidor del grupo':s.Ready?'Este equipo':'Sin conexión')
 txt('state',messages[stage]||'Sin conexión');el('state').classList.toggle('on',live)
 el('start').disabled=(!s.Ready&&!s.Locked)||stage!=='idle'||s.Phase==='stopping'
 txt('start',live?(film?'Cinema encendido':'Bot ya en línea'):stage==='starting'?'Iniciando…':film?'Encender Cinema':'Encender bot')
 el('restart').hidden=film||!s.Admin||!live
 el('stop').hidden=!s.Admin||!['online','starting'].includes(stage)
 txt('stop',film?'Apagar Cinema':'Apagar bot')
 el('share').hidden=!s.Group||!s.Admin||!s.URL
 txt('notice',(!film&&live?'El bot ya está en línea.'+(s.Cinema==='online'?' Cinema está activo.':''):s.Message)||(s.Ready?'Todo listo para iniciar.':'Revisa la instalación del bot.'))
 txt('tip',s.Locked?'El token del bot es privado. Nunca lo publiques en GitHub.':s.Group?s.Admin?'El servicio de grupo continúa al cerrar el Hub. Apagar el bot también cierra las salas.':'El anfitrión gestiona la cola, los videos y los ajustes desde su PC.':s.Ready?'El bot sigue en segundo plano al cerrar la pestaña o el Hub. Para detenerlo, vuelve aquí y pulsa Apagar bot.':'Instala tu bot configurado en Bot-Privado o coloca grupo.json junto al ejecutable del Hub.')
 txt('cpu',stats.cpu!=null?stats.cpu+' %':'—');txt('ram',stats.ram?stats.ram+' MiB':'—');txt('uptime',stats.seconds!=null?clock(stats.seconds):'—')
 txt('count',(film?stats.rooms:stats.players)?.reduce((n,t)=>n+t.count,0)||0)
 if(film)cinema(s,d,stats,prefix)
 else{
  music(stats,live,prefix)
  txt('version',d.yt||'Buscando el motor…');el('yt').disabled=!!d.updating
  if(!dirty&&d.logs?.at(-1)?.message==='Ajustes guardados.')txt('saved','Guardado')
  if(!dirty&&d.config&&knownConfig!==JSON.stringify(d.config)){
   knownConfig=JSON.stringify(d.config)
   el('prefix').value=prefix
   for(const [k,x] of Object.entries(prefs))x.checked=d.config[k]!==false
  }
 }
 logs(d)
}
let serial=0
async function act(op='status',data={}){
 if(activating&&op==='status'&&el('kitDialog').open)return
 if(busy)return
 clearTimeout(timer)
 const id=++serial
 busy=op!=='status'
 let delay=1000
 try{
  const res=await fetch(op,{method:'POST',headers:{'X-Hub-Bot':op,'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify(data)})
  if(id!==serial)return
  if(!res.ok)throw Error((await res.text()).trim()||'No se pudo conectar.')
  const s=await res.json()
  if(id!==serial||s.cancelled)return
  if(op==='config'){dirty=false;knownConfig=JSON.stringify(s.Details?.config);txt('saved','Enviado')}
  render(s)
  delay=busy?240:s.Group&&!s.Admin?4500:1000
 }catch(e){
  if(id!==serial)return
  if(op==='status'){render({Phase:'offline',Cinema:'offline',Message:e.message});delay=4000}
  else toast(e.message)
 }finally{
  if(id===serial){busy=false;timer=setTimeout(()=>act(),delay)}
 }
}
el('start').onclick=()=>lastStatus?.Locked?openKit(lastStatus.Direct):act(film?'cinema':'start')
el('stop').onclick=()=>act(film?'cinema-off':'stop')
for(const [id,op] of Object.entries({restart:'restart',refresh:'status',yt:'yt',cancel:'cancel'}))el(id).onclick=()=>act(op)
el('prepare').onclick=()=>act('prepare',{mode:el('mode').value,quality:el('quality').value})
el('copy').onclick=async()=>{try{await navigator.clipboard.writeText(el('url').value);txt('copy','Copiado');setTimeout(()=>txt('copy','Copiar'),1800)}catch{el('url').select();toast('Pulsa Ctrl+C para copiar la dirección.')}}
el('freeze').onclick=()=>{frozen=!frozen;txt('freeze',frozen?'Reanudar vista':'Pausar vista')}
el('clearLog').onclick=()=>{clearTime=Date.now();el('log').replaceChildren();cache.log=null}
act()
el('pack').onclick=async()=>{
 el('pack').disabled=true
 el('result').textContent='Preparando el ZIP junto a Cuatro Peso Hub.exe…'
 try{
  const res=await fetch('pack',{method:'POST',headers:{'X-Hub-Bot':'pack'}})
  if(!res.ok)throw Error((await res.text()).trim())
  const data=await res.json()
  el('result').textContent='Listo. Busca '+data.file+' junto a Cuatro Peso Hub.exe.'
 }catch(e){el('result').textContent=e.message}
 finally{el('pack').disabled=false}
}
