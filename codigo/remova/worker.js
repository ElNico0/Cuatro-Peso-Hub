importScripts('ort.wasm.min.js')
ort.env.wasm.numThreads=1
ort.env.wasm.wasmPaths=new URL('./',location.href).href
let engine
onmessage=async({data:{model,rgba}})=>{
 try{
  if(!engine)engine=await ort.InferenceSession.create(model,{executionProviders:['wasm'],graphOptimizationLevel:'all'})
  const n=320*320,input=new Float32Array(3*n)
  let max=1
  for(let i=0;i<rgba.length;i+=4)max=Math.max(max,rgba[i],rgba[i+1],rgba[i+2])
  for(let j=0;j<3;j++)for(let i=0;i<n;i++)input[j*n+i]=(rgba[4*i+j]/max-[.485,.456,.406][j])/[.229,.224,.225][j]
  const result=await engine.run({[engine.inputNames[0]]:new ort.Tensor('float32',input,[1,3,320,320])},[engine.outputNames[0]])
  const values=result[engine.outputNames[0]].data
  let min=Infinity,high=-Infinity
  for(const v of values){min=Math.min(v,min);high=Math.max(v,high)}
  if(!(high-min>1e-6))throw Error('No se detectó un sujeto.')
  for(let i=0;i<n;i++){
   rgba[4*i]=rgba[4*i+1]=rgba[4*i+2]=255
   rgba[4*i+3]=255*((values[i]-min)/(high-min)-.025)/.95
  }
  postMessage({rgba},[rgba.buffer])
 }catch(e){console.error(e);postMessage({error:'No se pudo procesar la foto. Prueba Lite o reinstala el modelo.'})}
}
