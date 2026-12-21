'use strict'
const $=s=>document.getElementById(s),rate=44100,show=(id,on)=>$(id).hidden=!on
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const back=()=>parent.postMessage('library',location.origin)
let timer,installed=false,requesting=false,context,original,tracks=[],worker,busy=false,offset=0,epoch=0,playing=false,animation,solo=-1,filename='',tick
let modelsReady={},removeId='',first=true,lastMode='',historyCut=[],startMark=0,endMark=0
const packs={pro:['Profesional',1415950413],multi:['Multipista',136428532],vocals:['Voz e instrumental',29703204],kara:['Principal y coros',52786726]}
const gpuPacks={'native-cuda':'NVIDIA · CUDA','native-rocm':'AMD · ROCm (MIGraphX)'}
const mb=n=>(n/1e6).toFixed(1).replace('.',',')+' MB'
$('back').onclick=back
function screen(setup){
 show('workspace',!setup);show('intro',setup);show('manage',!setup)
}
function setup(){
 pause();screen(true);$('error').textContent=''
}
$('manage').onclick=setup
async function models(Action='status',ID=''){
 if(requesting)return
 requesting=true;clearTimeout(timer);$('error').textContent=''
 try{
  const res=await fetch('models',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Action,ID})})
  if(!res.ok)throw Error()
  const s=await res.json(),m=s.Installed,loading=!!s.Busy
  modelsReady=m;installed=(m.pro&&m.native)||(m.wasm&&(m.multi||m.vocals))
  for(const [id,[name,size]] of Object.entries(packs)){
   const b=$(id),ready=m[id]&&(id==='pro'?m.native:m.wasm)
   b.textContent=id==='kara'&&!m.wasm?'Instalar · '+mb(size):ready?'Desinstalar':'Instalar · '+mb(size+(m.wasm?0:11210254))
   if(id==='pro'&&!ready)b.textContent='Instalar · 1,43 GB'
   b.setAttribute('aria-label',b.textContent+' · '+name)
   b.className=ready?'remove':id==='multi'?'primary':''
   b.disabled=loading||(id==='kara'&&!(m.vocals||m.multi)&&!ready)
   b.onclick=()=>{
    if(!ready)return models('install',id)
    removeId=id
    $('warning').textContent='Se quitará «'+name+'». Tus archivos guardados se conservarán. El motor se elimina al quitar el último modelo.'
    $('confirm').showModal()
   }
  }
  for(const [id,name] of Object.entries(gpuPacks)){
   const available=id in m
   show('pack-'+id,available)
   if(!available)continue
   const b=$(id),ready=!!m[id]
   b.textContent=ready?'Desinstalar':'Instalar'
   b.setAttribute('aria-label',b.textContent+' · '+name)
   b.className=ready?'remove':''
   b.disabled=loading||(!ready&&!(m.pro&&m.native))
   b.onclick=()=>{
    if(!ready)return models('install',id)
    removeId=id
    $('warning').textContent='Se quitará «'+name+'». Tus archivos guardados se conservarán. Profesional seguirá funcionando con DirectML o CPU.'
    $('confirm').showModal()
   }
  }
  if(first){screen(!installed||loading);first=false}
  if(!installed||loading)screen(true)
  $('headline').textContent=installed?'Gestionar IA':'Elige tu IA'
  $('engine').textContent='Profesional incluye su motor. Los demás modelos comparten un motor de 11,2 MB.'
  $('later').textContent=installed?'Abrir estudio':'Ahora no';$('later').disabled=loading
  show('loading',loading);$('error').textContent=s.Error||''
  if(loading){
   $('loadBar').value=s.Bytes/Math.max(1,s.Total)*100
   const busyName=packs[s.Busy]?packs[s.Busy][0]:gpuPacks[s.Busy]||s.Busy
   $('amount').textContent=busyName+' · '+mb(s.Bytes)+' de '+mb(s.Total)
   timer=setTimeout(()=>models(),400)
  }else{
   if(m.pro&&m.native&&!lastPro)lastMode='pro'
   else if(!lastMode||!m[lastMode]||(!lastMulti&&m.multi))lastMode=m.multi?'multi':m.vocals?'vocals':m.pro?'pro':'multi'
   lastPro=m.pro
   lastMulti=m.multi
   $('mode').value=lastMode
   if(!m.kara)$('extra').checked=false
   updateMode()
   if(!installed&&original){original=null;tracks=[];historyCut=[];$('tracks').replaceChildren();show('project',false);show('drop',true);show('modePanel',true);$('workspace').classList.remove('loaded')}
  }
 }catch{screen(true);$('error').textContent='No se pudo consultar la IA. Vuelve a abrir Vocalia.'}
 finally{requesting=false}
}
let lastMulti=false,lastPro=false
function updateMode(){
 const multi=$('mode').value==='multi',missing=!modelsReady[$('mode').value]
 const hint=$('hint'),proMode=$('mode').value==='pro'
 show('extraLabel',!proMode);show('studio',proMode&&!missing)
 if(proMode&&!missing){
  hint.textContent='Elige pistas o analiza hasta tres fragmentos para obtener sugerencias. La IA puede omitir instrumentos o mezclar sonidos.'
  proUpdate()
  return
 }
 hint.textContent=missing?'Instala este modo para utilizarlo.':multi?'Voces, batería, bajo, guitarra, piano y otros. La separación puede tardar varios minutos.':'Separa todas las voces del acompañamiento.'
 if(!modelsReady.pro||!modelsReady.multi||!modelsReady.kara||missing){
  const b=document.createElement('button');b.textContent=missing?'Instalar modelo':!modelsReady.pro?'Añadir Profesional':!modelsReady.multi?'Añadir multipista':'Añadir coros'
  b.onclick=setup;hint.append(b)
 }
 $('separate').disabled=missing||busy
}
$('mode').onchange=()=>{lastMode=$('mode').value;updateMode()}
$('extra').onchange=()=>{if(!modelsReady.kara){$('extra').checked=false;setup()}}
$('later').onclick=()=>installed?screen(false):back()
$('cancel').onclick=()=>models('cancel')
$('keep').onclick=()=>$('confirm').close()
$('remove').onclick=()=>{$('confirm').close();models('remove',removeId)}
window.addEventListener("DOMContentLoaded",()=>models())
function lock(on){
 busy=on
 for(const id of ['manage','choose','change','mix','format','separate','mode','extra','zip','extract','cut','reset','source','undo'])$(id).disabled=on
 document.querySelectorAll('.export,#hint button').forEach(b=>b.disabled=on)
 if(!on){$('undo').disabled=!historyCut.length;updateMode()}
}
function pause(){
 if(playing){
  offset=Math.min(original.duration,context.currentTime-epoch)
  playing=false
  for(const t of tracks){t.src.stop();t.src.disconnect();t.gain.disconnect();t.src=null;t.gain=null}
 }
 cancelAnimationFrame(animation);$('play').textContent='▶';$('play').ariaLabel='Reproducir'
}
function refresh(){
 if(playing)offset=Math.max(0,context.currentTime-epoch)
 if(offset>=original.duration){pause();offset=0}
 $('current').textContent=clock(offset);$('seek').value=offset
 for(const t of tracks)wave(t)
 if(playing)animation=requestAnimationFrame(refresh)
}
function level(i){return solo===i||(solo<0&&!tracks[i].muted)?tracks[i].level:0}
function levels(){
 tracks.forEach((t,i)=>{
  if(t.gain)t.gain.gain.setTargetAtTime(level(i),context.currentTime,.012)
  if(t.solo){
   t.mute.classList.toggle('on',t.muted);t.mute.setAttribute('aria-pressed',t.muted)
   t.canvas.parentElement.classList.toggle('quiet',!level(i))
   t.solo.classList.toggle('on',solo===i);t.solo.setAttribute('aria-pressed',solo===i)}
 })
}
async function play(){
 if(!original)return
 await context.resume()
 if(playing||!original)return
 if(offset>=original.duration)offset=0
 epoch=context.currentTime+.035-offset
 tracks.forEach((t,i)=>{
  t.src=context.createBufferSource();t.src.buffer=t.buffer
  t.gain=context.createGain();t.gain.gain.value=level(i)
  t.src.connect(t.gain).connect(context.destination);t.src.start(epoch+offset,offset)
 })
 playing=true;$('play').textContent='Ⅱ';$('play').ariaLabel='Pausar';refresh()
}
function seek(seconds){
 const resume=playing;pause();offset=seconds;refresh();if(resume)play()
}
$('play').onclick=()=>playing?pause():play()
$('seek').oninput=()=>seek(+$('seek').value)
function wave(t){
 const g=t.canvas.getContext('2d'),w=t.canvas.width,h=t.canvas.height
 g.clearRect(0,0,w,h)
 for(let i=0;i<t.peaks.length;i++){
  const y=Math.max(3,Math.min(1,t.peaks[i])*h*.95)
  g.fillStyle=i/t.peaks.length<=offset/original.duration?'#f0efff':t.color
  g.fillRect(i*5,(h-y)/2,3.3,y)
 }
}
const palette=['#b49aff','#63d9c1','#f5b376','#82baff','#f494b4','#e3cf79','#81dbf1','#c0da81']
function render(buffers,names=['Original'],keep=false){
 const saved=keep?tracks:[]
 const mark=keep?offset:0
 if(!keep){historyCut=[];startMark=0;endMark=original.duration}

 pause();offset=0;solo=-1;$('tracks').replaceChildren()
 const split=names[0]!=='Original'
 $('workspace').classList.add('loaded');show('modePanel',!split);show('reset',split)
 show('overlap',split&&$('mode').value==='pro');show('output',split);show('separate',!split)
 tracks=buffers.map((buffer,i)=>{
  const name=names[i],prior=saved.find(t=>t.name===name)
  const row=document.createElement('div');row.className='track';row.style.setProperty('--accent',palette[i%palette.length])
  row.innerHTML='<b>'+name+'</b><canvas width="1150" height="120"></canvas>'+(split?'<div class="controls"><button aria-pressed="false">Solo</button><button class="mute" title="Silenciar">M</button><input type="range" min="0" max="100" value="100" aria-label="Volumen de '+name+'"><output>100 %</output><button class="export" aria-label="Guardar '+name+'">Guardar</button></div>':'')
  $('tracks').append(row)
  const canvas=row.querySelector('canvas'),ch=buffer.getChannelData(0),peaks=new Float32Array(230)
  for(let j=0;j<ch.length;j+=Math.max(1,Math.floor(ch.length/180000))){
   const bin=Math.floor(j*peaks.length/ch.length)
   peaks[bin]=Math.max(peaks[bin],Math.abs(ch[j]))
  }
  const t={name,buffer,level:prior?.level??1,muted:name==='Melodía'?true:prior?.muted||false,canvas,peaks,color:palette[i%palette.length]}
  canvas.onclick=e=>seek(e.offsetX/canvas.clientWidth*original.duration)
  if(split){
   t.mute=row.querySelector('.mute');t.mute.ariaLabel='Silenciar '+name
   t.mute.onclick=()=>{t.muted=!t.muted;solo=-1;levels()}
   row.querySelector('input').value=Math.round(t.level*100)
   row.querySelector('output').textContent=Math.round(t.level*100)+' %'
   t.solo=row.querySelector('button');t.solo.setAttribute('aria-label','Escuchar solo '+name)
   t.solo.onclick=()=>{solo=solo===i?-1:i;levels()}
   row.querySelector('input').oninput=e=>{t.level=e.target.value/100;row.querySelector('output').textContent=e.target.value+' %';levels()}
   row.querySelector('.export').onclick=()=>save(i)
  }
  return t
 })
 $('duration').textContent=clock(original.duration);$('seek').max=original.duration
 $('filename').textContent=filename;$('metadata').textContent='44,1 kHz · '+(split?buffers.length+(buffers.length===1?' pista':' pistas'):'Audio original')
 offset=mark;levels();if(split)options()
 show('project',true);show('drop',false);show('player',true);refresh()
}
async function openAudio(file){
 if(!file||busy||!installed)return
 pause();lock(true);$('error').textContent='Leyendo el audio…'
 try{
  if(file.size>512*1024*1024)throw Error('El archivo supera los 512 MB.')
  context??=new AudioContext({sampleRate:rate})
  const decoded=await context.decodeAudioData(await file.arrayBuffer())
  if(decoded.duration<.1||decoded.numberOfChannels>2)throw Error('Usa un archivo mono o estéreo de al menos 0,1 segundos.')
  filename=file.name;original=decoded;clearScan();render([original]);$('error').textContent=''
 }catch(e){$('error').textContent=e.name==='Error'?e.message:'No se pudo leer el archivo. Prueba con WAV o MP3.'}
 finally{lock(false)}
}
$('choose').onclick=$('change').onclick=()=>$('file').click()
$('file').onchange=e=>{openAudio(e.target.files[0]);e.target.value=''}
document.ondragover=e=>{e.preventDefault();$('workspace').classList.add('over')}
document.ondragleave=()=>$('workspace').classList.remove('over')
document.ondrop=e=>{e.preventDefault();document.ondragleave();if(!$('workspace').hidden)openAudio(e.dataTransfer.files[0])}
const stereo=()=>context.createBuffer(2,original.length,rate)
const channelsOf=buffer=>[0,1].map(i=>buffer.getChannelData(Math.min(i,buffer.numberOfChannels-1)))
function endJob(message=''){
 partial=null;worker?.terminate();worker=null;clearInterval(tick)
 lock(false);show('job',false);show('player',true);show('modePanel',tracks[0]?.name==='Original')
 $('error').textContent=message
}
$('stop').onclick=()=>{abortPro();endJob('Proceso cancelado. Puedes volver a intentarlo.')}
$('reset').onclick=()=>{pause();render([original]);$('error').textContent='';updateMode()}
let startTime,progress
function beginJob(){
 pause();lock(true);show('modePanel',false);show('job',true);show('player',false);$('error').textContent=''
 startTime=Date.now();progress='Preparando'
 tick=setInterval(()=>report(progress),500)
}
function report(text,value){
 progress=text
 if(value===null)$('bar').removeAttribute('value')
 else if(value!==undefined)$('bar').value=value
 $('step').textContent=text+' · '+clock((Date.now()-startTime)/1000)
}
let partial=null
function failed(err){
 console.error(err)
 if(partial){
  const {buffers,names}=partial
  endJob('No se pudieron separar los coros. Conservamos las voces juntas y el resto de las pistas.')
  render(buffers,names);return
 }
 endJob('No se pudo procesar el audio. Prueba una canción más corta o reinstala el modelo en Gestionar IA.')
}
function processWith(url,receive){
 worker?.terminate()
 const w=worker=new Worker(url)
 w.onerror=e=>{if(worker===w)failed(e.message)}
 w.onmessage=({data:d})=>{
  if(worker!==w)return
  try{if(d.error)throw Error(d.error);receive(d)}catch(e){failed(e)}
 }
 return w
}
function runMDX(input,backing,done){
 const label=backing?'Separando voz principal y coros':'Separando voces'
 report('Cargando IA · '+label,null)
 const a=stereo(),b=stereo(),src=channelsOf(input)
 const w=processWith(backing?'worker.js?kara':'worker.js',d=>{
  if(d.start){report(label);return}
  for(let i=0;i<2;i++){
   const x=a.getChannelData(i),y=b.getChannelData(i)
   for(let j=0;j<d.used;j++){
    const k=d.pos+j
    x[k]=d.pair[i][j]*(backing?1.065:1.035)
    y[k]=src[i][k]-x[k]
   }
  }
  const pct=100*(d.pos+d.used)/input.length
  report(label+' · '+Math.floor(pct)+' %',pct)
  if(d.done)done(backing?[b,a]:[a,b])
 })
 const channels=src.map(c=>c.slice())
 w.postMessage({channels},channels.map(c=>c.buffer))
}
function runMulti(done){
 const n=original.length,size=343980,src=channelsOf(original)
 const buffers=Array.from({length:6},stereo)
 report('Cargando IA multipista',null)
 function send(pos){
  const samples=new Float32Array(2*size)
  for(let i=0;i<2;i++)samples.set(src[i].subarray(pos,pos+size),i*size)
  w.postMessage({samples,length:n},[samples.buffer])
 }
 const w=processWith('demucs.js',d=>{
  if(d.start){report('Separando seis pistas');return}
  const {data,used,pos}=d
  for(let c=0;c<2;c++){
   const rows=buffers.map(b=>b.getChannelData(c))
   for(let i=0;i<6;i++){
    const k=(2*i+c)*used
    rows[i].set(data.subarray(k,k+used),pos)
   }
   // Assign the small reconstruction residual to Otros so unity gain sums to the input.
   for(let j=pos;j<pos+used;j++)
    rows[2][j]=src[c][j]-rows[0][j]-rows[1][j]-rows[3][j]-rows[4][j]-rows[5][j]
  }
  const pct=(pos+used)/n*100
  report('Separando seis pistas · '+Math.floor(pct)+' %',pct)
  if(d.done)done([3,0,1,4,5,2].map(i=>buffers[i]))
  else send(pos+used)
 })
 send(0)
}
$('separate').onclick=()=>{
 if(!original||busy||!modelsReady[$('mode').value])return
 if($('mode').value==='pro')return runPro(false)
 beginJob()
 const multi=$('mode').value==='multi'
 const names=multi?['Voces','Batería','Bajo','Guitarra','Piano','Otros']:['Voces','Instrumental']
 function complete(buffers){
  if($('extra').checked&&modelsReady.kara){
   partial={buffers,names}
   runMDX(buffers[0],true,voices=>{
    endJob();render([...voices,...buffers.slice(1)],['Voz principal','Coros',...names.slice(1)])
   })
  }else{endJob();render(buffers,names)}
 }
 try{if(multi)runMulti(complete);else runMDX(original,false,complete)}catch(e){failed(e)}
}
function options(){
 const prev=$('source').value
 for(const id of ['source','segment','dest'])$(id).replaceChildren()
 if(tracks.some(t=>t.name==='Otros'))$('source').add(new Option('Guitarra, piano y otros','group'))
 $('dest').add(new Option('Crear pista','new'))
 tracks.forEach((t,i)=>{
  if(t.name==='Melodía')return
  $('source').add(new Option(t.name,i))
  $('segment').add(new Option(t.name,i))
  $('dest').add(new Option('A '+t.name,i))
 })
 if(tracks.some(t=>t.name==='Instrumental'))$('source').value=String(tracks.findIndex(t=>t.name==='Instrumental'))
 if(prev&&historyCut.length&&Array.from($('source').options).some(o=>o.value===prev))$('source').value=prev
 $('undo').disabled=!historyCut.length
 marks()
}
function marks(){
 $('markA').textContent='Inicio · '+startMark.toFixed(2)+' s'
 $('markB').textContent='Fin · '+endMark.toFixed(2)+' s'
}
$('markA').onclick=()=>{startMark=offset;marks()}
$('markB').onclick=()=>{endMark=offset;marks()}
function transferCut(cut,undo=false){
 const {from,to,lo,hi}=cut
 for(let c=0;c<2;c++){
  const a=from.getChannelData(c),b=to.getChannelData(c)
  if(undo){
   for(let j=lo;j<hi;j++){b[j]-=cut.samples[c][j-lo];a[j]+=cut.samples[c][j-lo]}
  }else{
   const section=a.slice(lo,hi)
   for(let j=lo;j<hi;j++){
    const fade=Math.min(1,lo===0?1:(j-lo)/220,hi===original.length?1:(hi-1-j)/220)
    section[j-lo]*=fade;b[j]+=section[j-lo];a[j]-=section[j-lo]
   }
   cut.samples.push(section)
  }
 }
}
function redraw(list){
 render(list.map(t=>t.buffer),list.map(t=>t.name),true)
}
$('cut').onclick=()=>{
 const from=tracks[+$('segment').value],dest=$('dest').value,added=dest==='new'
 const lo=Math.round(startMark*rate),hi=Math.min(original.length,Math.round(endMark*rate))
 if(hi-lo<441||from===tracks[+dest]){$('error').textContent='Elige un tramo de al menos 0,01 s y otra pista de destino.';return}
 pause()
 try{
  const list=tracks.slice()
  const target=added?{name:'Pista '+(1+list.filter(t=>t.name.startsWith('Pista ')).length),buffer:stereo()}:tracks[+dest]
  const cut={from:from.buffer,to:target.buffer,lo,hi,added,samples:[]}
  transferCut(cut);historyCut.push(cut);if(historyCut.length>8)historyCut.shift()
  if(added)list.push(target)
  const prev=$('segment').value
  redraw(list);$('segment').value=prev;$('dest').value=String(list.indexOf(target))
  $('error').textContent=''
 }catch{ $('error').textContent='Memoria insuficiente para crear otra pista.' }
}
$('undo').onclick=()=>{
 if(!historyCut.length)return
 pause();const cut=historyCut.pop();transferCut(cut,true)
 redraw(tracks.filter(t=>!cut.added||t.buffer!==cut.to))
}
$('extract').onclick=()=>{
 const id=$('source').value
 const selected=id==='group'?tracks.filter(t=>['Guitarra','Piano','Otros'].includes(t.name)):[tracks[+id]]
 beginJob();report('Extrayendo melodía',null)
 try{
  const channels=[0,1].map(c=>{
   const ch=new Float32Array(original.length)
   for(const t of selected){
    const src=t.buffer.getChannelData(c)
    for(let i=0;i<ch.length;i++)ch[i]+=src[i]
   }
   return ch
  })
  const w=processWith('melody.js',d=>{
   if(d.pct!==undefined){report('Extrayendo melodía · '+d.pct+' %',d.pct);return}
   const buffer=stereo()
   d.channels.forEach((ch,i)=>buffer.copyToChannel(ch,i))
   const list=tracks.filter(t=>t.name!=='Melodía')
   list.push({name:'Melodía',buffer})
   endJob();redraw(list);$('source').value=id
  })
  w.postMessage({channels},channels.map(c=>c.buffer))
 }catch(e){failed(e)}
}
function header(n){
 const buf=new ArrayBuffer(44),v=new DataView(buf)
 function text(pos,s){for(let j=0;j<s.length;j++)v.setUint8(pos+j,s.charCodeAt(j))}
 text(0,'RIFF');v.setUint32(4,36+n*4,true);text(8,'WAVEfmt ');v.setUint32(16,16,true)
 v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,4*rate,true)
 v.setUint16(32,4,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,n*4,true)
 return buf
}
async function encode(i,fmt){
  const n=original.length,pcm=new Int16Array(n*2)
  const mix=tracks.map((t,k)=>i<0?level(k):Number(i===k))
  for(let c=0;c<2;c++){
   const tmp=new Float32Array(n)
   tracks.forEach((t,k)=>{
    if(!mix[k])return
    const samples=t.buffer.getChannelData(c)
    for(let j=0;j<n;j++)tmp[j]+=samples[j]*mix[k]
   })
   for(let j=0;j<n;j++)pcm[2*j+c]=Math.min(32767,Math.max(-32768,Math.round(tmp[j]*32767)))
  }
  let blob
  if(fmt==='mp3'){
   const res=await fetch('mp3',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:pcm})
   if(!res.ok)throw Error()
   blob=await res.blob()
  }else blob=new Blob([header(n),pcm],{type:'audio/wav'})
  return blob
}
async function save(i){
 if(busy)return
 lock(true)
 const all=i===-2,fmt=$('format').value,stem=all?'Pistas':i<0?'Mezcla':tracks[i].name
 $('error').textContent='Preparando '+stem+'…'
 await new Promise(r=>setTimeout(r,25))
 try{
  let blob
  if(all){
   const archive=new TrackArchive()
   for(let k=0;k<tracks.length;k++){
    $('error').textContent='Guardando '+tracks[k].name+' · '+(k+1)+' de '+tracks.length
    await new Promise(r=>setTimeout(r,15))
    await archive.add(tracks[k].name+'.'+fmt,await encode(k,fmt))
   }
   blob=archive.finish()
  }else blob=await encode(i,fmt)
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename.replace(/\.[^.]+$/,'')+'-'+stem+'.'+(all?'zip':fmt);a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);$('error').textContent=''
 }catch{$('error').textContent=all?'No se pudo crear el ZIP. Prueba con MP3 o guarda cada pista por separado.':'Error al exportar. Comprueba el espacio disponible y prueba con WAV.'}
 finally{lock(false)}
}
$('mix').onclick=()=>save(-1)
$('zip').onclick=()=>save(-2)
