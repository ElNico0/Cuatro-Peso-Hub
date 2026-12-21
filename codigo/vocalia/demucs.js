'use strict'
// HT-Demucs 6s uses fixed 7.8 s stereo windows. Crossfade predictions,
// keeping a single overlap in memory. The UI sends one window at a time.
importScripts('ort.wasm.min.js')
ort.env.wasm.wasmPaths=new URL('./',location.href).href
ort.env.wasm.numThreads=1
const size=343980,fade=44100
let session,tail=null,pos=0
onmessage=async({data:{samples,length}})=>{
 try{
  if(!session){
   // Avoid a large allocation when constant-folding the half-precision weights.
   session=await ort.InferenceSession.create('htdemucs_6s_fp16weights.onnx',{
    executionProviders:['wasm'],graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false
   })
   postMessage({start:true})
  }
  const count=Math.min(size,length-pos),done=pos+count===length,used=done?count:count-fade
  const tensor=new ort.Tensor('float32',samples,[1,2,size])
  const out=(await session.run({mix:tensor})).stems
  const y=out.data
  if(y.length!==12*size||!Number.isFinite(y[0]))throw Error('Predicción inválida')
  const data=new Float32Array(12*used)
  const next=done?null:new Float32Array(12*fade)
  for(let row=0;row<12;row++){
   const start=row*size
   if(tail)for(let j=0;j<fade;j++){
    const f=.5-.5*Math.cos(Math.PI*(j+1)/fade)
    y[start+j]=tail[row*fade+j]*(1-f)+y[start+j]*f
   }
   data.set(y.subarray(start,start+used),row*used)
   if(next)next.set(y.subarray(start+used,start+size),row*fade)
  }
  out.dispose();tensor.dispose()
  tail=next
  postMessage({data,used,pos,done},[data.buffer])
  pos+=used
 }catch(e){postMessage({error:String(e.message||e)})}
}
