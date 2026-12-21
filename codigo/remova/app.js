'use strict'
const $=id=>document.getElementById(id)
const names={lite:'Lite · U²-Net P',full:'Completo · U²-Net'}
const labels={lite:'u2netp.onnx',full:'u2net.onnx'}
let state,timer,toRemove,worker,running=false,photo,baseMask,mask,mode='erase',stroke,history=[],pending=false
const canvas=$('result'),ctx=canvas.getContext('2d'),back=()=>parent.postMessage('library',location.origin)
$('back').onclick=back
function stop(){worker?.terminate();worker=null}
const installed=()=>Object.keys(names).filter(k=>state.Installed[k]&&state.Installed.wasm)
function screen(setup){
 $('setup').hidden=!setup;$('editor').hidden=setup
 $('open').disabled=setup||running;$('manage').hidden=setup
 if(!setup){
  const prior=$('model').value
  $('model').replaceChildren(...installed().map(k=>new Option(names[k],k)))
  if(installed().includes(prior))$('model').value=prior
  if($('model').value!==prior)stop()
 }
}
function renderModels(){
 const has=installed().length>0,busy=!!state.Busy
 $('heading').textContent=has?'Gestionar IA':'Instala la IA de Remova'
 $('models').replaceChildren()
 for(const k of Object.keys(names)){
  const div=document.createElement('div'),button=document.createElement('button')
  const exists=state.Installed[k],size=(k==='lite'?4.575:175.998)+(state.Installed.wasm?0:11.21)
  div.className='model'
  div.innerHTML='<div><strong>'+names[k]+'</strong><span>'+(k==='lite'?'Menor consumo':'Más capacidad')+' · '+(exists?'<span class="ok">Instalado</span>':size.toFixed(1).replace('.',',')+' MB')+'</span></div>'
  button.textContent=exists?'Desinstalar':'Instalar'
  button.className=exists?'red':k==='lite'?'accent':''
  button.disabled=busy
  button.onclick=()=>{
   if(exists){
    toRemove=k
    $('confirmText').textContent=names[k]+'. '+(installed().length<2?'También se quitará el motor compartido. ':'')+'Tus imágenes guardadas se conservarán.'
    $('confirm').showModal()
   }else models('install',k)
  }
  div.append(button);$('models').append(div)
 }
 $('space').textContent=state.Installed.wasm?'El motor compartido (11,2 MB) se elimina al quitar el último modelo.':'Los tamaños incluyen el motor compartido de 11,2 MB. Solo se descarga una vez.'
 $('installing').hidden=!busy;$('failure').textContent=state.Error
 $('later').textContent=has?'Ir al editor':'Ahora no'
 if(busy){
  $('progress').value=100*state.Bytes/Math.max(1,state.Total)
  $('amount').textContent='Instalando '+names[state.Busy]+' · '+Math.floor($('progress').value)+' %'
 }
}
async function models(Action='status',ID=''){
 clearTimeout(timer)
 try{
  const r=await fetch('models',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Action,ID})})
  if(!r.ok)throw Error()
  const first=!state,was=state?.Busy
  state=await r.json()
  if(first)screen(!installed().length||state.Busy)
  if(was&&!state.Busy&&!state.Error&&installed().includes(was)){screen(false);$('model').value=was;stop()}
  renderModels()
  if(state.Busy)timer=setTimeout(()=>models(),400)
 }catch{screen(true);$('failure').textContent='No se pudo consultar la IA. Vuelve a abrir esta pestaña.'}
}
$('later').onclick=()=>installed().length?screen(false):back()
$('cancel').onclick=()=>models('cancel')
$('keep').onclick=()=>$('confirm').close()
$('remove').onclick=()=>{stop();$('confirm').close();models('remove',toRemove)}
$('manage').onclick=()=>{screen(true);renderModels();models()}
$('model').onchange=stop
models()
function layer(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return c}
function message(text){$('status').textContent=text}
function lock(on){
 running=on
 for(const id of ['open','manage','model','process','pick','example'])$(id).disabled=on
 $('process').disabled=on||!photo
 $('controls').disabled=on||!mask;$('compare').disabled=on||!mask
}
function draw(original=false){
 if(!photo)return
 ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(photo,0,0)
 if(mask&&!original){
  ctx.globalCompositeOperation='destination-in'
  ctx.filter=+$('soft').value?'blur('+$('soft').value+'px)':'none'
  ctx.drawImage(mask,0,0);ctx.filter='none';ctx.globalCompositeOperation='source-over'
 }
 $('compare').textContent=original?'Ver recorte':'Ver original'
 $('undo').disabled=!history.length
}
async function load(file){
 if(running||!file||!$('setup').hidden)return
 lock(true)
 try{
  const img=await createImageBitmap(file)
  if(img.width*img.height>24000000||Math.max(img.width,img.height)>12000){img.close();throw Error('Usa una imagen de hasta 24 megapíxeles y 12 000 px por lado.')}
  photo?.close();photo=img
  canvas.width=img.width;canvas.height=img.height
  mask=baseMask=null;history=[];$('soft').value=0;$('softValue').value='0 px'
  $('title').textContent=file.name||'Ejemplo.jpg';$('dims').textContent=img.width+' × '+img.height
  $('empty').hidden=true;canvas.hidden=false;fitPhoto();draw()
  process()
 }catch(e){lock(false);message(e.message.startsWith('Usa')?e.message:'Abre un archivo de imagen válido.')}
}
function process(){
 if(!photo)return
 lock(true);message('Analizando en tu equipo…')
 const c=layer(320,320),g=c.getContext('2d')
 g.imageSmoothingQuality='high';g.drawImage(photo,0,0,320,320)
 const rgba=g.getImageData(0,0,320,320).data
 if(!worker)worker=new Worker('worker.js')
 worker.onerror=()=>{stop();lock(false);message('Error del motor. Vuelve a instalar la IA.')}
 worker.onmessage=({data})=>{
  if(data.error){stop();lock(false);message(data.error);return}
  g.putImageData(new ImageData(data.rgba,320,320),0,0);baseMask=c;reset()
  lock(false);message('Fondo eliminado · retoca con el pincel o guarda la imagen')
 }
 worker.postMessage({model:labels[$('model').value],rgba},[rgba.buffer])
}
function reset(){
 mask=layer(canvas.width,canvas.height)
 const g=mask.getContext('2d');g.imageSmoothingQuality='high';g.drawImage(baseMask,0,0,mask.width,mask.height)
 history=[];draw()
}
$('process').onclick=process
$('open').onclick=$('pick').onclick=()=>$('file').click()
$('file').onchange=e=>{load(e.target.files[0]);e.target.value=''}
$('example').onclick=async()=>load(await (await fetch('cover.jpg')).blob())
document.ondragover=e=>{e.preventDefault();$('stage').classList.add('over')}
document.ondragleave=()=>$('stage').classList.remove('over')
document.ondrop=e=>{e.preventDefault();$('stage').classList.remove('over');load(e.dataTransfer.files[0])}
document.onpaste=e=>load(e.clipboardData.files[0])
$('compare').onclick=()=>draw($('compare').textContent==='Ver original')
$('bg').onchange=e=>canvas.style.background=e.target.value
$('soft').oninput=e=>{$('softValue').value=e.target.value+' px';draw()}
$('size').oninput=e=>$('brush').value=e.target.value+' px'
for(const key of ['erase','restore'])$(key).onclick=()=>{mode=key;for(const k of ['erase','restore'])$(k).classList.toggle('selected',k===mode)}
$('reset').onclick=reset
$('undo').onclick=()=>{if(history.length){mask=history.pop();draw()}}
function point(e){
 const r=canvas.getBoundingClientRect(),s=canvas.width/r.width
 return [(e.clientX-r.left)*s,(e.clientY-r.top)*s,s]
}
function brush(e){
 if(!mask||running||moving||space||hand)return
 const [x,y,s]=point(e),z=+$('size').value,box=$('stage').getBoundingClientRect()
 $('cursor').hidden=false
 Object.assign($('cursor').style,{width:z+'px',height:z+'px',left:(e.clientX-box.left)+'px',top:(e.clientY-box.top)+'px'})
 if(!stroke)return
 const g=mask.getContext('2d')
 g.globalCompositeOperation=mode==='erase'?'destination-out':'source-over'
 g.lineCap='round';g.lineWidth=z*s;g.strokeStyle='white';g.beginPath()
 g.moveTo(stroke[0],stroke[1]);g.lineTo(x+.001,y);g.stroke();stroke=[x,y]
 if(!pending){pending=true;requestAnimationFrame(()=>{draw();pending=false})}
}
canvas.onpointerdown=e=>{
 if(!mask||running||e.button!==0)return
 if(hand||space||moving)return
 const last=layer(mask.width,mask.height);last.getContext('2d').drawImage(mask,0,0)
 history.push(last);if(history.length>Math.max(1,Math.min(10,Math.floor(30000000/(mask.width*mask.height)))))history.shift()
 canvas.setPointerCapture(e.pointerId);stroke=point(e);brush(e)
}
canvas.onpointermove=brush
canvas.onlostpointercapture=canvas.onpointerup=canvas.onpointercancel=()=>{stroke=null}
canvas.onpointerleave=()=>$('cursor').hidden=true
$('format').onchange=e=>$('save').textContent='Guardar '+(e.target.value==='png'?'PNG':'WebP')
$('save').onclick=()=>{
 draw()
 const fmt=$('format').value,name=$('title').textContent.replace(/\.[^.]+$/,'')
 canvas.toBlob(blob=>{
  if(!blob)return message('No se pudo exportar la imagen.')
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name+'-remova.'+fmt;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
 },'image/'+fmt,.96)
}

// The image and mask remain in source pixels. Only the preview is transformed.
const stage=$('stage')
let zoom=1,dx=0,dy=0,moving=null,space=false,hand=false
function positionPhoto(){
 if(!photo||!stage.clientWidth||!stage.clientHeight)return
 const w=stage.clientWidth,h=stage.clientHeight,base=Math.min(1,w/photo.width,h/photo.height)
 canvas.style.width=photo.width*base+'px';canvas.style.height=photo.height*base+'px'
 const clamp=(shift,span)=>Math.sign(shift)*Math.min(Math.abs(shift),Math.max(0,span/2))
 dx=clamp(dx,photo.width*base*zoom-w)
 dy=clamp(dy,photo.height*base*zoom-h)
 canvas.style.transform='translate('+dx+'px,'+dy+'px) scale('+zoom+')'
 $('factor').value=Math.round(zoom*100)+' %'
 $('less').disabled=zoom<=1;$('more').disabled=zoom>=16
 $('hand').disabled=zoom<=1
 if(zoom<=1)hand=false
 updateCursor()
}
function updateCursor(){
 $('cursor').hidden=true
 $('hand').classList.toggle('selected',hand)
 $('hand').setAttribute('aria-pressed',hand)
 stage.classList.toggle('move',hand||space)
 stage.classList.toggle('drag',!!moving)
}
function fitPhoto(){
 $('zoom').hidden=false;zoom=1;dx=dy=0;hand=false;moving=null;positionPhoto()
}
function magnify(target,x=0,y=0){
 if(!photo||stroke||moving)return
 const next=Math.max(1,Math.min(16,target))
 dx=x-(x-dx)*next/zoom;dy=y-(y-dy)*next/zoom
 zoom=next;positionPhoto()
}
$('fit').onclick=fitPhoto
$('more').onclick=()=>magnify(zoom*1.25)
$('less').onclick=()=>magnify(zoom/1.25)
$('hand').onclick=()=>{hand=!hand;updateCursor()}
stage.addEventListener('wheel',e=>{
 if(!photo||!e.deltaY)return
 e.preventDefault()
 const box=stage.getBoundingClientRect()
 magnify(zoom*Math.pow(1.25,-Math.sign(e.deltaY)),e.clientX-box.left-box.width/2,e.clientY-box.top-box.height/2)
 if(e.target===canvas&&!moving&&!hand&&!space)brush(e)
},{passive:false})
stage.addEventListener('pointerdown',e=>{
 if(!photo||stroke||moving||!(e.button===1||(e.button===0&&(hand||space))))return
 e.preventDefault();e.stopPropagation()
 moving={x:e.clientX-dx,y:e.clientY-dy,id:e.pointerId};stage.setPointerCapture(e.pointerId);updateCursor()
},true)
stage.addEventListener('pointermove',e=>{
 if(moving?.id!==e.pointerId)return
 dx=e.clientX-moving.x;dy=e.clientY-moving.y;positionPhoto()
})
for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,e=>{
 if(moving?.id===e.pointerId){moving=null;updateCursor()}
})
document.addEventListener('keydown',e=>{
 if(!photo||$('editor').hidden||$('confirm').open||e.altKey||e.metaKey||e.ctrlKey||e.target.tagName==='SELECT')return
 if(e.code==='Space'&&!stroke){e.preventDefault();space=true;updateCursor()}
 if(e.key==='+'||e.key==='=')magnify(zoom*1.25)
 if(e.key==='-')magnify(zoom/1.25)
 if(e.key==='0')fitPhoto()
})
document.addEventListener('keyup',e=>{if(e.code==='Space'){space=false;updateCursor()}})
window.addEventListener('blur',()=>{moving=null;stroke=null;space=false;updateCursor()})
new ResizeObserver(positionPhoto).observe(stage)
