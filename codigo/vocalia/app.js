'use strict'
const $=s=>document.getElementById(s),rate=44100,show=(id,on)=>$(id).hidden=!on
const clock=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0')
const back=()=>parent.postMessage('library',location.origin)
let timer,installed=false,requesting=false,context,original,tracks=[],worker,busy=false,offset=0,epoch=0,playing=false,animation,solo=-1,filename='',tick
$('back').onclick=back
function screen(setup){
 show('workspace',!setup);show('intro',setup);show('manage',!setup)
}
async function models(Action='status'){
 if(requesting)return
 requesting=true;clearTimeout(timer);$('error').textContent=''
 try{
  const res=await fetch('models',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Action,ID:'vocals'})})
  if(!res.ok)throw Error()
  const s=await res.json()
  installed=s.Installed.vocals&&s.Installed.wasm
  const loading=Boolean(s.Busy)
  screen(!installed||loading)
  $('headline').textContent='Instala la IA de Vocalia'
  $('install').className='primary';$('install').textContent=loading?'Cancelar descarga':'Instalar IA'
  $('later').textContent='Ahora no';$('later').disabled=loading
  show('loading',loading);$('error').textContent=s.Error
  if(loading){
   $('loadBar').value=s.Bytes/Math.max(1,s.Total)*100
   $('amount').textContent=(s.Bytes/1e6).toFixed(1)+' de '+(s.Total/1e6).toFixed(1)+' MB · '+Math.floor($('loadBar').value)+' %'
   timer=setTimeout(()=>models(),450)
  }
 }catch{screen(true);$('error').textContent='No se pudo consultar el estado de la IA. Vuelve a abrir Vocalia.'}
 finally{requesting=false}
}
$('later').onclick=()=>installed?screen(false):back()
$('install').onclick=()=>{if(installed)$('confirm').showModal();else models($('loading').hidden?'install':'cancel')}
$('manage').onclick=()=>{
 if(busy)return
 pause();screen(true);$('headline').textContent='Gestionar IA'
 $('install').textContent='Desinstalar';$('install').className='remove';$('later').textContent='Volver al editor'
}
$('keep').onclick=()=>$('confirm').close()
$('remove').onclick=()=>{
 $('confirm').close();pause();tracks=[];original=null;$('tracks').replaceChildren()
 show('project',false);show('drop',true);models('remove')
}
models()
function lock(on){
 busy=on
 for(const id of ['manage','choose','change','mix','format','separate'])$(id).disabled=on
 document.querySelectorAll('.export').forEach(b=>b.disabled=on)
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
function level(i){return solo<0||solo===i?tracks[i].level:0}
function levels(){
 tracks.forEach((t,i)=>{
  if(t.gain)t.gain.gain.setTargetAtTime(level(i),context.currentTime,.012)
  if(t.solo){t.solo.classList.toggle('on',solo===i);t.solo.setAttribute('aria-pressed',solo===i)}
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
function render(buffers){
 pause();offset=0;solo=-1;$('tracks').replaceChildren()
 const split=buffers.length>1
 show('output',split);show('separate',!split)
 tracks=buffers.map((buffer,i)=>{
  const name=split?['Voz','Instrumental'][i]:'Original'
  const row=document.createElement('div');row.className='track'
  row.innerHTML='<b>'+name+'</b><canvas width="1150" height="120"></canvas>'+(split?'<div class="controls"><button aria-pressed="false">Solo</button><input type="range" min="0" max="100" value="100" aria-label="Volumen de '+name+'"><output>100 %</output><button class="export" aria-label="Guardar '+name+'">Guardar</button></div>':'')
  $('tracks').append(row)
  const canvas=row.querySelector('canvas'),ch=buffer.getChannelData(0),peaks=new Float32Array(230)
  for(let j=0;j<ch.length;j+=Math.max(1,Math.floor(ch.length/180000))){
   const bin=Math.floor(j*peaks.length/ch.length)
   peaks[bin]=Math.max(peaks[bin],Math.abs(ch[j]))
  }
  const t={name,buffer,level:1,canvas,peaks,color:i?'#65dbc6':'#aa92ff'}
  canvas.onclick=e=>seek(e.offsetX/canvas.clientWidth*original.duration)
  if(split){
   t.solo=row.querySelector('button');t.solo.setAttribute('aria-label','Escuchar solo '+name)
   t.solo.onclick=()=>{solo=solo===i?-1:i;levels()}
   row.querySelector('input').oninput=e=>{t.level=e.target.value/100;row.querySelector('output').textContent=e.target.value+' %';levels()}
   row.querySelector('.export').onclick=()=>save(i)
  }
  return t
 })
 $('duration').textContent=clock(original.duration);$('seek').max=original.duration
 $('filename').textContent=filename;$('metadata').textContent='44,1 kHz · '+(split?'2 pistas':'Audio original')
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
  filename=file.name;original=decoded;render([original]);$('error').textContent=''
 }catch(e){$('error').textContent=e.name==='Error'?e.message:'No se pudo leer el archivo. Prueba con WAV o MP3.'}
 finally{lock(false)}
}
$('choose').onclick=$('change').onclick=()=>$('file').click()
$('file').onchange=e=>{openAudio(e.target.files[0]);e.target.value=''}
document.ondragover=e=>{e.preventDefault();$('workspace').classList.add('over')}
document.ondragleave=()=>$('workspace').classList.remove('over')
document.ondrop=e=>{e.preventDefault();document.ondragleave();if(!$('workspace').hidden)openAudio(e.dataTransfer.files[0])}
function endJob(message=''){
 worker?.terminate();worker=null;clearInterval(tick)
 lock(false);show('job',false);show('player',true)
 $('error').textContent=message
}
$('stop').onclick=()=>endJob('Separación cancelada. Puedes volver a intentarlo.')
$('separate').onclick=()=>{
 if(!original||busy)return
 pause();lock(true);show('job',true);show('player',false);$('bar').removeAttribute('value');$('error').textContent=''
 const start=Date.now()
 let progress='Preparando el modelo'
 const update=()=>$('step').textContent=progress+' · '+clock((Date.now()-start)/1000)
 update();tick=setInterval(update,500)
 try{
  const n=original.length,channels=[0,1].map(i=>original.getChannelData(Math.min(i,original.numberOfChannels-1)).slice())
  const voice=context.createBuffer(2,n,rate),music=context.createBuffer(2,n,rate)
  worker=new Worker('worker.js')
  worker.onerror=()=>endJob('No se pudo iniciar el motor de audio. Reinstala la IA desde Gestionar IA.')
  worker.onmessage=({data:d})=>{
   if(d.error){console.error(d.error);endJob('El modelo no pudo procesar esta canción. Prueba un archivo más corto o reinstala la IA.');return}
   if(d.start){progress='Separando pistas';update();return}
   for(let i=0;i<2;i++){
    const input=original.getChannelData(Math.min(i,original.numberOfChannels-1)),v=voice.getChannelData(i),m=music.getChannelData(i)
    for(let j=0;j<d.used;j++){
     const ix=d.pos+j
     v[ix]=d.pair[i][j]*1.035
     m[ix]=input[ix]-v[ix]
    }
   }
   const percent=100*(d.pos+d.used)/n
   $('bar').value=percent;progress='Separando pistas · '+Math.floor(percent)+' %';update()
   if(d.done){endJob();render([voice,music])}
  }
  worker.postMessage({channels},channels.map(c=>c.buffer))
 }catch{endJob('No hay memoria suficiente para este audio. Prueba un archivo más corto.')}
}
function header(n){
 const buf=new ArrayBuffer(44),v=new DataView(buf)
 function text(pos,s){for(let j=0;j<s.length;j++)v.setUint8(pos+j,s.charCodeAt(j))}
 text(0,'RIFF');v.setUint32(4,36+n*4,true);text(8,'WAVEfmt ');v.setUint32(16,16,true)
 v.setUint16(20,1,true);v.setUint16(22,2,true);v.setUint32(24,rate,true);v.setUint32(28,4*rate,true)
 v.setUint16(32,4,true);v.setUint16(34,16,true);text(36,'data');v.setUint32(40,n*4,true)
 return buf
}
async function save(i){
 if(busy)return
 lock(true)
 const fmt=$('format').value,stem=i<0?'Mezcla':tracks[i].name
 $('error').textContent='Preparando '+stem+'…'
 await new Promise(r=>setTimeout(r,25))
 try{
  const n=original.length,pcm=new Int16Array(n*2),g0=i<0?level(0):Number(i===0),g1=i<0?level(1):Number(i===1)
  for(let c=0;c<2;c++){
   const v=tracks[0].buffer.getChannelData(c),m=tracks[1].buffer.getChannelData(c)
   for(let j=0;j<n;j++)pcm[2*j+c]=Math.min(32767,Math.max(-32768,Math.round((v[j]*g0+m[j]*g1)*32767)))
  }
  let blob
  if(fmt==='mp3'){
   const res=await fetch('mp3',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:pcm})
   if(!res.ok)throw Error()
   blob=await res.blob()
  }else blob=new Blob([header(n),pcm],{type:'audio/wav'})
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=filename.replace(/\.[^.]+$/,'')+'-'+stem+'.'+fmt;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);$('error').textContent=''
 }catch{$('error').textContent='Error al exportar. Comprueba el espacio disponible y prueba con WAV.'}
 finally{lock(false)}
}
$('mix').onclick=()=>save(-1)
