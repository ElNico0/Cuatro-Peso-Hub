'use strict'
// KUIELab A (all vocals) and UVR Karaoke 2 (backing on isolated vocals).
const backing=location.search==='?kara'
const model=backing?'UVR_MDXNET_KARA_2.onnx':'kuielab_a_vocals.onnx'
importScripts('ort.wasm.min.js')
ort.env.wasm.wasmPaths=new URL('./',location.href).href
ort.env.wasm.numThreads=1
const R=backing?5:3,M=backing?1024:2048,N=M*R,F=2048,T=backing?256:512,H=1024,block=(T-1)*H,margin=8192,step=block-2*margin
const real=new Float64Array(N),imag=new Float64Array(N),win=new Float64Array(N)
const co=new Float64Array(N),si=new Float64Array(N),rev=new Uint16Array(M)
for(let k=0;k<N;k++){
 const a=2*Math.PI*k/N
 co[k]=Math.cos(a);si[k]=-Math.sin(a);win[k]=.5-.5*co[k]
}
for(let j=0;j<M;j++)rev[j]=(rev[j>>1]>>1)|((j&1)*(M/2))
// Decompose N into R transforms of power-of-two length M.
const re=new Float64Array(R),im=new Float64Array(R)
function fft(){
 for(let size=2;size<=M;size*=2){
  const half=size>>1,skip=N/size
  for(let base=0;base<N;base+=size){
   for(let j=base,k=0;j<base+half;j++,k+=skip){
    const l=j+half,x=real[l]*co[k]-imag[l]*si[k],y=imag[l]*co[k]+real[l]*si[k]
    real[l]=real[j]-x;imag[l]=imag[j]-y;real[j]+=x;imag[j]+=y
   }
  }
 }
 for(let j=0;j<M;j++){
  for(let q=0;q<R;q++){re[q]=real[j+q*M];im[q]=imag[j+q*M]}
  for(let k=j;k<N;k+=M){
   let r=re[0],i=im[0]
   for(let q=1;q<R;q++){
    const a=k*q%N
    r+=re[q]*co[a]-im[q]*si[a];i+=re[q]*si[a]+im[q]*co[a]
   }
   real[k]=r;imag[k]=i
  }
 }
}
function analyse(channels,start){
 const spec=new Float32Array(4*F*T)
 for(let c=0;c<2;c++){
  const ch=channels[c],base=c*2*F*T
  for(let t=0;t<T;t++){
   const offset=start+t*H-N/2
   imag.fill(0)
   for(let j=0;j<N;j++)real[(j%R)*M+rev[(j/R)|0]]=(ch[offset+j]||0)*win[j]
   fft()
   for(let f=3;f<F;f++){const i=base+f*T+t;spec[i]=real[f];spec[i+F*T]=imag[f]}
  }
 }
 return spec
}
function synthesise(spec,c){
 const output=new Float32Array(block),base=c*2*F*T
 for(let t=0;t<T;t++){
  real.fill(0);imag.fill(0)
  for(let f=1;f<F;f++){
   const i=base+t+f*T,j=(f%R)*M+rev[(f/R)|0],k=((N-f)%R)*M+rev[((N-f)/R)|0]
   real[j]=real[k]=spec[i];imag[j]=-spec[i+F*T];imag[k]=spec[i+F*T]
  }
  fft()
  const off=t*H-N/2
  // Sum of squared Hann windows for N/H overlaps.
  for(let j=Math.max(0,-off);j<Math.min(N,block-off);j++)output[off+j]+=real[j]*win[j]/(N*(3*N/(8*H)))
 }
 return output
}
onmessage=async({data:{channels}})=>{
 try{
  const session=await ort.InferenceSession.create(model,{executionProviders:['wasm']})
  postMessage({start:true})
  const len=channels[0].length,overlap=8192
  let pos=0,previous=null
  while(pos<len){
   const input=analyse(channels,pos-margin)
   const out=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,4,F,T])})
   const data=out[session.outputNames[0]].data
   if(data.length!==input.length)throw Error('Salida incompatible')
   const count=Math.min(step,len-pos),done=pos+count===len
   const pair=[0,1].map(c=>{
    const y=synthesise(data,c).slice(margin,margin+count)
    if(previous)for(let j=0;j<Math.min(overlap,count);j++){
     const f=.5-.5*Math.cos(Math.PI*j/overlap)
     y[j]=y[j]*f+previous[c][j]*(1-f)
    }
    return y
   })
   previous=done?null:pair.map(v=>v.slice(-overlap))
   const used=done?count:count-overlap
   postMessage({pair,pos,used,len,done},pair.map(a=>a.buffer))
   if(done)break
   pos+=used
  }
 }catch(e){postMessage({error:String(e.message||e)})}
}
