// Motor aislado. La imagen entrante nunca se transmite a la red.
const binary = str=>{const raw=atob(str);const b=new Uint8Array(raw.length);for(let i=0;i<b.length;i++)b[i]=raw.charCodeAt(i);return b};
const engine='%%ENGINE%%';
let engineAPI, av1;
function validate(w,h){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>16384||h>16384||w*h>50000000)throw Error('El límite es de 50 megapíxeles y 16 384 px por lado. Baja la escala o ajusta las dimensiones.');
}
async function decode(file,kind){
 if(kind==='TIFF'){
  let data=await file.arrayBuffer(),pages=UTIF.decode(data);
  let page=pages.find(p=>p.t256&&p.t257);
  if(!page)throw Error('El TIFF no contiene una imagen compatible.');
  validate(page.t256[0],page.t257[0]);
  UTIF.decodeImage(data,page,pages);
  if(!page.data)throw Error('No se pudo leer la compresión TIFF.');
  let rgba=new Uint8ClampedArray(UTIF.toRGBA8(page));
  return createImageBitmap(new ImageData(rgba,page.width,page.height));
 }
 try{return await createImageBitmap(file,{imageOrientation:'from-image'})}
 catch{throw Error('El archivo está dañado o este navegador no admite su formato.')}
}
function surface(w,h){
 const area=new OffscreenCanvas(w,h);
 const cx=area.getContext('2d',{willReadFrequently:true});
 if(!cx)throw Error('No hay memoria para esta imagen. Reduce el tamaño.');
 return [area,cx];
}
async function probe(src){
 let scale=Math.min(1,144/Math.max(src.width,src.height));
 const [thumb,ctx]=surface(Math.max(1,Math.round(src.width*scale)),Math.max(1,Math.round(src.height*scale)));
 ctx.imageSmoothingQuality='high';ctx.drawImage(src,0,0,thumb.width,thumb.height);
 const alpha=ctx.getImageData(0,0,thumb.width,thumb.height).data.some((v,i)=>i%4===3&&v<255);
 return {width:src.width,height:src.height,alpha,thumbnail:await thumb.convertToBlob({type:'image/png'})};
}
function bmp(rgba,w,h){
 const step=(3*w+3)&~3,bytes=new Uint8Array(54+step*h),d=new DataView(bytes.buffer);
 const set=(a,v)=>d.setUint32(a,v,true);
 bytes.set([66,77]);set(2,bytes.length);set(10,54);set(14,40);set(18,w);set(22,h);set(26,1|(24<<16));set(34,step*h);set(38,3780);set(42,3780);
 for(let y=0;y<h;y++){
  let k=54+(h-1-y)*step;
  for(let i=y*w*4,lim=i+w*4;i<lim;i+=4){bytes[k++]=rgba[i+2];bytes[k++]=rgba[i+1];bytes[k++]=rgba[i]}
 }
 return new Blob([bytes],{type:'image/bmp'});
}
function gif(pixels,w,h){
 const {quantize,applyPalette,GIFEncoder}=self.gifLib;
 const hasAlpha=pixels.some((v,i)=>(i&3)===3&&v<128);
 const stride=Math.max(1,Math.ceil(w*h/120000)), sample=new Uint8Array(Math.ceil(w*h/stride)*4);
 let j=0;
 for(let k=0;k<pixels.length;k+=4*stride){
  if(pixels[k+3]<128)continue;
  sample[j++]=pixels[k];sample[j++]=pixels[k+1];sample[j++]=pixels[k+2];sample[j++]=255;
 }
 const palette=j?quantize(sample.slice(0,j),hasAlpha?255:256,{format:'rgb565'}):[[0,0,0]];
 const index=applyPalette(pixels,palette,'rgb565');
 let ti=0;
 if(hasAlpha){ti=palette.length;palette.push([0,0,0]);for(let i=0;i<index.length;i++)if(pixels[i*4+3]<128)index[i]=ti;}
 if(palette.length===1)palette.push([0,0,0]);
 const encoder=GIFEncoder();encoder.writeFrame(index,w,h,{palette,transparent:hasAlpha,transparentIndex:ti,repeat:-1});encoder.finish();
 return new Blob([encoder.bytesView()],{type:'image/gif'});
}
async function encode(surface,ctx,cfg,avifBytes){
 const {w,h,fmt,q}=cfg;
 if(['png','jpg','webp'].includes(fmt)){
  const mime='image/'+(fmt==='jpg'?'jpeg':fmt);
  const blob=await surface.convertToBlob({type:mime,quality:q/100});
  if(blob.type!==mime)throw Error('Este navegador no puede crear '+fmt.toUpperCase()+'. Prueba en Edge o Chrome.');
  return blob;
 }
 const data=ctx.getImageData(0,0,w,h).data;
 if(fmt==='bmp')return bmp(data,w,h);
 if(fmt==='tiff')return new Blob([UTIF.encodeImage(data,w,h,{t338:[2],t305:['Pixora']})],{type:'image/tiff'});
 if(fmt==='gif')return gif(data,w,h);
 if(fmt==='avif'){
   if(!av1)av1=await Module({wasmBinary:avifBytes,locateFile:x=>x});
   const output=av1.encode(new Uint8Array(data.buffer),w,h,{quality:q,qualityAlpha:100,denoiseLevel:0,tileColsLog2:0,tileRowsLog2:0,speed:8,subsample:3,chromaDeltaQ:false,sharpness:0,tune:0,enableSharpYUV:false,bitDepth:8,lossless:q===100});
   if(!output)throw Error('No se pudo generar el archivo AVIF. Prueba con una imagen más pequeña.');
   return new Blob([output],{type:'image/avif'});
 }
 throw Error('Elige un formato de salida.');
}
async function enhance(src,ctx,cfg){
 const {w,h,method,sharp}=cfg;
 const factor=w/src.width, ai=method==='ai' && [2,3,4].includes(factor) && h===src.height*factor;
 if(method==='pixel'||(!ai&&!sharp))return;
 if(!engineAPI){
  try{engineAPI=(await WebAssembly.instantiate(binary(engine),{})).instance.exports;}
  catch{throw Error('Activa WebAssembly en el navegador o usa el método Estándar con la nitidez en 0 %.')}
 }
 const {memory,upscale,sharpen}=engineAPI,begin=engineAPI.__heap_base.value,output=begin+(ai?src.width*src.height*4:0),end=output+w*h*4;
 if(end>memory.buffer.byteLength)memory.grow(Math.ceil((end-memory.buffer.byteLength)/65536));
 const buf=new Uint8ClampedArray(memory.buffer,output,w*h*4);
 buf.set(ctx.getImageData(0,0,w,h).data);
 if(ai){
   const [a,sc]=surface(src.width,src.height);sc.drawImage(src,0,0);
   new Uint8Array(memory.buffer,begin,output-begin).set(sc.getImageData(0,0,src.width,src.height).data);
   a.width=a.height=1;
   const step=Math.max(24,Math.round(80000/src.width));
   for(let row=0;row<src.height;row+=step){
     const next=Math.min(src.height,row+step);
     upscale(begin,output,src.width,src.height,factor,row,next);
     postMessage({progress:Math.round(8+65*next/src.height)});
   }
 }
 if(sharp)sharpen(output,w,h,sharp/100);
 ctx.putImageData(new ImageData(buf,w,h),0,0);
}
async function run(input){
 const {file,kind,cfg,preview,avifBytes}=input;
 const src=await decode(file,kind);
 try{
  validate(src.width,src.height);
  if(!cfg){postMessage({info:await probe(src)});return;}
  const {w,h,fmt,bg}=cfg;
  validate(w,h);
  if(fmt==='webp'&&(w>16383||h>16383))throw Error('WebP permite hasta 16 383 px por lado.');
  if(fmt==='avif'&&w*h>20000000)throw Error('Para AVIF elige un tamaño de hasta 20 megapíxeles.');
  const [area,ctx]=surface(w,h);
  postMessage({progress:5});
  ctx.imageSmoothingEnabled=cfg.method!=='pixel';ctx.imageSmoothingQuality='high';ctx.drawImage(src,0,0,w,h);
  await enhance(src,ctx,cfg);
  if(fmt==='jpg'||fmt==='bmp'){
   ctx.globalCompositeOperation='destination-over';ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);ctx.globalCompositeOperation='source-over';
  }
  postMessage({progress:79});
  const blob=await encode(area,ctx,cfg,avifBytes);
  if(blob.size<1)throw Error('El archivo generado está vacío.');
  if(!preview){postMessage({blob});return;}
  const result=['tiff','png','bmp'].includes(fmt)?area.transferToImageBitmap():await createImageBitmap(blob);
  postMessage({blob,original:src,result},[src,result]);
 }finally{src.close()}
}
self.onmessage=e=>run(e.data).catch(err=>postMessage({error:err.message||'La imagen no se pudo procesar.'}));
