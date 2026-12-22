'use strict'
let avcSupported=false,view=null,drag=null,wheelAt=0
const surface=$('movie'),ctx=surface.getContext('2d',{alpha:false,desynchronized:true})
if(window.VideoDecoder)VideoDecoder.isConfigSupported({codec:'avc1.42E01F',optimizeForLatency:true}).then(r=>avcSupported=r.supported).catch(()=>{})
function fitScreen(){
 const stage=$('stage')
 if(surface.hidden||!surface.width||!surface.height)return
 const k=Math.min(stage.clientWidth/surface.width,stage.clientHeight/surface.height)
 surface.style.width=surface.width*k+'px'
 surface.style.height=surface.height*k+'px'
}
new ResizeObserver(fitScreen).observe($('stage'))
function allowInput(on){
 $('remote').hidden=!on
 $('access').classList.toggle('on',on)
 $('access').textContent=on?'Control activo':'Solo vista'
 surface.classList.toggle('active',on)
 if(!on)drag=null
}
function stopVideo(){
 const v=view;view=null
 if(v){
  v.abort.abort();clearInterval(v.stats)
  if(v.decoder&&v.decoder.state!=='closed')v.decoder.close()
  $('stats').textContent='Esperando a Android'
  surface.width=1;surface.height=1;surface.hidden=true;$('idle').hidden=true
  if(!live)$('idle').hidden=false
 }
 allowInput(false);$('vError').textContent=''
}
function updateDisplay(v,frame){
 try{
  if(v!==view||v.decoder.state==='closed')return
  const resized=surface.width!==frame.displayWidth||surface.height!==frame.displayHeight
  if(resized){
   surface.width=frame.displayWidth;surface.height=frame.displayHeight;drag=null
  }
  ctx.drawImage(frame,0,0)
  v.rendered=frame.timestamp;v.count++
  if(resized||surface.hidden){surface.hidden=false;$('idle').hidden=true;fitScreen()}
 }finally{frame.close()}
}
function decode(v,head,bytes){
 const flags=head.getUint8(12),key=!!(flags&1)
 const width=head.getUint16(8),height=head.getUint16(10)
 const sequence=head.getUint32(4)
 v.last=performance.now()
 v.canControl=!!(flags&2)
 if(!v.canControl&&!$('remote').hidden)allowInput(false)
 if(!bytes.length)return
 const type=flags&4?'avc1.42E01F':'vp8'
 const signature=[width,height,type].join('/')
 if(v.signature!==signature){
  if(!key)return
  if(v.decoder&&v.decoder.state!=='closed')v.decoder.close()
  v.rendered=0;drag=null;allowInput(false);surface.hidden=true
  v.signature=signature;v.label=(type==='vp8'?'VP8':'H.264')+' · '+width+' × '+height
  v.decoder=new VideoDecoder({output:f=>updateDisplay(v,f),error:()=>{
   if(view===v){v.fail=true;v.abort.abort()}
  }})
  v.decoder.configure({codec:type,codedWidth:width,codedHeight:height,optimizeForLatency:true})
 }
 if(v.decoder.decodeQueueSize>6){v.skip=true}
 if(v.skip&&!key)return
 if(key)v.skip=false
 v.decoder.decode(new EncodedVideoChunk({type:key?'key':'delta',timestamp:sequence,data:bytes}))
}
async function watchVideo(id){
 stopVideo()
 const v=view={id,abort:new AbortController(),count:0,at:performance.now(),last:0,rendered:0}
 $('stats').textContent='Iniciando video…'
 v.stats=setInterval(()=>{
  if(v!==view)return
  const now=performance.now()
  if(v.label){
   const fps=Math.round(v.count*1000/(now-v.at))
   $('stats').textContent=v.label+' · '+(fps?fps+' FPS':'Imagen fija')
   allowInput(!!(v.rendered&&v.canControl&&!v.skip&&now-v.last<2400))
  }
  v.at=now;v.count=0
 },1000)
 try{
  if(!window.VideoDecoder)throw Error('WebCodecs no disponible')
  const r=await fetch(url('watch',{stream:id}),{method:'POST',body:'',signal:v.abort.signal})
  if(!r.ok)throw Error('Sin señal')
  const reader=r.body.getReader()
  const header=new Uint8Array(13),head=new DataView(header.buffer)
  let at=0,payload=null
  while(view===v){
   const {value,done}=await reader.read()
   if(done)break
   let pos=0
   while(pos<value.length){
    const dst=payload||header
    const take=Math.min(dst.length-at,value.length-pos)
    dst.set(value.subarray(pos,pos+take),at);pos+=take;at+=take
    if(at!==dst.length)continue
    at=0
    if(!payload){
     const n=head.getUint32(0)
     if(n>3145728)throw Error('Tamaño inválido')
     payload=new Uint8Array(n)
     if(n)continue
    }
    decode(v,head,payload);payload=null
   }
  }
 }catch(e){
  if(view!==v)return
  if(v.fail||e.name==='NotSupportedError'||!window.VideoDecoder){
   avcSupported=false
   stopVideo();$('vError').textContent='No se pudo decodificar el video. Detén la transmisión en Android y prueba el modo Compatible.'
   view={id,abort:new AbortController()};return
  }
 }finally{if(view===v){stopVideo();if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})}}
}
function sendGesture(action,a=[0,0],b=a,ms=65){
 const v=view
 if(!v||!v.rendered||!v.canControl||$('remote').hidden||v.skip||performance.now()-v.last>2500)return
 post('gesture',{stream:v.id,seq:v.rendered,action,x:a[0],y:a[1],endX:b[0],endY:b[1],ms:Math.min(1600,Math.max(30,Math.round(ms)))})
 .then(()=>{$('vError').textContent=''}).catch(e=>{$('vError').textContent=e.message})
}
function point(e){
 const rect=surface.getBoundingClientRect()
 const scaled=x=>Math.min(10000,Math.max(0,Math.round(x*10000)))
 return [scaled((e.clientX-rect.left)/rect.width),scaled((e.clientY-rect.top)/rect.height)]
}
surface.onpointerdown=e=>{
 if(e.button!==0||!e.isPrimary||$('remote').hidden)return
 surface.setPointerCapture(e.pointerId);drag={p:point(e),start:performance.now(),id:e.pointerId}
}
surface.onpointercancel=()=>{drag=null}
surface.onpointerup=e=>{
 if(!drag||drag.id!==e.pointerId)return
 const d=drag;drag=null
 const end=point(e),dist=Math.hypot(end[0]-d.p[0],end[1]-d.p[1])
 const ms=performance.now()-d.start
 sendGesture(1,d.p,dist<55?d.p:end,dist<55&&ms<350?65:ms)
}
surface.oncontextmenu=e=>{e.preventDefault();sendGesture(2)}
surface.addEventListener('wheel',e=>{
 if($('remote').hidden)return
 e.preventDefault()
 if(performance.now()-wheelAt<180)return
 wheelAt=performance.now()
 const x=point(e)[0],a=e.deltaY>0?6600:3400
 sendGesture(1,[x,a],[x,10000-a],155)
},{passive:false})
$('backPhone').onclick=()=>sendGesture(2)
$('homePhone').onclick=()=>sendGesture(3)
$('recentPhone').onclick=()=>sendGesture(4)
