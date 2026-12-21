'use strict'
// Predominant pitch from stereo harmonic salience, followed by a smooth
// harmonic mask. Keep the input phase and apply the same mask to both channels.
const N=4096,H=1024,F=N/2,rate=44100
const make=()=>new Float64Array(N)
const rev=new Uint16Array(N),co=make(),sn=make(),windowFn=make(),energy=make(),mask=make()
const spectra=[{r:make(),i:make()},{r:make(),i:make()}]
for(let k=0;k<N;k++){
 rev[k]=(rev[k>>1]>>1)|((k&1)<<11)
 co[k]=Math.cos(2*Math.PI*k/N);sn[k]=Math.sin(2*Math.PI*k/N)
 windowFn[k]=.5-.5*co[k]
}
function fft(r,i,inverse){
 for(let k=0;k<N;k++){
  const j=rev[k]
  if(j>k){
   const x=r[k],y=i[k];r[k]=r[j];i[k]=i[j];r[j]=x;i[j]=y
  }
 }
 for(let m=2;m<=N;m*=2){
  const h=m/2
  for(let a=0;a<N;a+=m)for(let j=a,k=0;j<a+h;j++,k+=N/m){
   const b=j+h,c=co[k],s=inverse?sn[k]:-sn[k],x=r[b]*c-i[b]*s,y=r[b]*s+i[b]*c
   r[b]=r[j]-x;i[b]=i[j]-y;r[j]+=x;i[j]+=y
  }
 }
}
function fundamental(previous){
 let best=0,pitch=0,peak=0
 for(let k=5;k<140;k++)peak=Math.max(peak,energy[k])
 if(peak<.005)return 0
 for(let k=7;k<=130;k++){
  if(energy[k]<peak*.14||energy[k]<energy[k-1]||energy[k]<energy[k+1])continue
  const f=k+.5*(energy[k-1]-energy[k+1])/(energy[k-1]+energy[k+1]-2*energy[k]||-1)
  let score=energy[k]
  for(let h=2;h<=10;h++){
   const j=Math.round(h*f)
   score+=Math.max(energy[j-1],energy[j],energy[j+1])/(h**.75)
  }
  if(previous)score*=1+.38*Math.exp(-8*Math.abs(Math.log2(previous/f)))
  if(score>best){pitch=f;best=score}
 }
 return pitch
}
onmessage=({data:{channels}})=>{
 try{
  const length=channels[0].length,out=channels.map(()=>new Float32Array(length))
  let pitch=0,progress=0
  for(let off=H-N;off<length;off+=H){
   for(let c=0;c<2;c++){
    const {r,i}=spectra[c],input=channels[c]
    i.fill(0)
    for(let j=0;j<N;j++)r[j]=(input[off+j]||0)*windowFn[j]
    fft(r,i,false)
   }
   const [a,b]=spectra
   for(let j=0;j<F;j++)energy[j]=Math.sqrt(a.r[j]**2+a.i[j]**2+b.r[j]**2+b.i[j]**2)
   pitch=fundamental(pitch)
   mask.fill(0)
   if(pitch)for(let h=1;h<=14&&h*pitch<F;h++){
    const center=h*pitch,span=Math.min(pitch*.44,2.9+center*.012)
    for(let j=Math.ceil(center-span);j<=center+span&&j<F;j++){
     const w=.5+.5*Math.cos(Math.PI*(j-center)/span)
     mask[N-j]=mask[j]=w/(1+.04*(h-1))
    }
   }
   for(let c=0;c<2;c++){
    const {r,i}=spectra[c]
    for(let j=0;j<N;j++){r[j]*=mask[j];i[j]*=mask[j]}
    fft(r,i,true)
    for(let j=Math.max(0,-off);j<Math.min(length-off,N);j++)out[c][off+j]+=r[j]*windowFn[j]/(N*1.5)
   }
   const pct=Math.floor(100*off/length)
   if(pct>progress){postMessage({pct});progress=pct}
  }
  postMessage({channels:out},out.map(c=>c.buffer))
 }catch(e){postMessage({error:String(e.message||e)})}
}
