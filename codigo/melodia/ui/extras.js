'use strict';
(()=>{
 const el=id=>document.getElementById(id);
 const text=(id,t)=>el(id).textContent=t;
 const visible=(id,b)=>el(id).hidden=!b;
 const welcome=el('welcome');
 const pref=el('enableNotice');
 pref.checked=welcome.dataset.welcome==='show';
 if(pref.checked)welcome.showModal();
 async function preference(skip){
  const res=await fetch('welcome?skip='+(skip?'1':'0'),{method:'POST'});
  if(!res.ok)throw Error();
  pref.checked=!skip
 }
 el('enter').onclick=async()=>{
  if(el('hideWelcome').checked){
   el('enter').disabled=true;
   try{await preference(true)}catch{
    el('hideWelcome').checked=false;
    text('welcomeError','No se pudo guardar la preferencia. Puedes entrar sin marcar la casilla.');
    visible('welcomeError',true);return
   }finally{el('enter').disabled=false}
  }
  welcome.close()
 };
 welcome.oncancel=e=>{e.preventDefault();el('enter').click()};
 pref.onchange=async()=>{
  pref.disabled=true;
  try{await preference(!pref.checked);text('prefStatus','Preferencia guardada.')}
  catch{pref.checked=!pref.checked;text('prefStatus','No se pudo guardar la preferencia.')}
  finally{pref.disabled=false}
 };
 function switchTo(photos){
  if(photos&&busy)return;
  if(photos)el('localView').pause();
  visible('convertersPane',!photos);visible('imagesPane',photos);
  el('convertersTab').setAttribute('aria-pressed',String(!photos));
  el('imagesTab').setAttribute('aria-pressed',String(photos));
  if(photos)el('photoUrl').focus()
 }
 el('imagesTab').onclick=()=>switchTo(true);
 el('convertersTab').onclick=()=>switchTo(false);
 new MutationObserver(()=>{el('imagesTab').disabled=el('create').disabled})
 .observe(el('create'),{attributes:true,attributeFilter:['disabled']});
 const grid=el('photoGrid'),input=el('photoUrl');
 let photos=[],task=null,total=0;
 const suffix={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/bmp':'bmp','image/avif':'avif','image/gif':'gif'};
 function note(s){text('photoNote',s);visible('photoNote',!!s)}
 function running(on){
  visible('inspect',!on);visible('stopPhotos',on);input.readOnly=on;
  visible('clearPhotos',!on&&!!input.value);el('photoInfo').classList.toggle('running',on);
 }
 function reset(){
  task?.abort();task=null;running(false);grid.replaceChildren();grid.classList.remove('single');
  for(const p of photos)if(p)URL.revokeObjectURL(p.href);
  photos=[];total=0;describe();note('');text('photoStatus','Tu galería');
  visible('emptyPhotos',true);visible('saveZip',false)
 }
 input.oninput=reset;
 el('clearPhotos').onclick=()=>{input.value='';reset();input.focus()};
 el('stopPhotos').onclick=()=>{reset();text('photoStatus','Búsqueda cancelada')};
 function add(blob,index,label){
  if(!blob.size||!suffix[blob.type]||total+blob.size>128*1024*1024)return;
  const num=String(index+1).padStart(2,'0'),name=label+'-'+num+'.'+suffix[blob.type];
  total+=blob.size;
  const href=URL.createObjectURL(blob);

  const box=document.createElement('article'),img=new Image(),buttons=document.createElement('div'),meta=document.createElement('div');
  box.className='card photoTile';box.style.order=index;
  img.alt='Imagen '+num;img.src=href;buttons.className='line';
  const id=document.createElement('strong'),sub=document.createElement('small');
  id.textContent='Imagen '+num;
  sub.textContent='Original · '+suffix[blob.type].toUpperCase()+' · '+(blob.size/1048576).toLocaleString('es-CL',{maximumFractionDigits:2})+' MB';
  img.onload=()=>{sub.textContent=img.naturalWidth+' × '+img.naturalHeight+' · '+sub.textContent};
  const link=document.createElement('button');
  const photo=photos[index]={blob,href,name,img,button:link};
  link.onclick=()=>savePictures(photo);
  describe();
  link.append(el('save').querySelector('svg').cloneNode(true),'Guardar');
  link.setAttribute('aria-label','Guardar imagen '+num);
  meta.append(id,sub);buttons.append(meta,link);box.append(img,buttons);grid.append(box)
 }
 async function find(){
  if(task)return;
  reset();
  const url=input.value.trim();
  if(!url){note('Pega un enlace para empezar.');input.focus();return}
  const ctrl=task=new AbortController(),signal=ctrl.signal;
  running(true);visible('emptyPhotos',false);text('photoStatus','Buscando imágenes…');
  try{
   const res=await fetch('gallery',{method:'POST',body:url,signal});
   if(!res.ok)throw Error((await res.text()).trim());
   let site='Imagen',count=1,message='';
   if(res.headers.get('Content-Type')?.startsWith('image/')){
    const blob=await res.blob();if(ctrl!==task)return;
    add(blob,0,site)
   }else{
    const g=await res.json();if(ctrl!==task)return;
    site=g.site;count=g.items.length;message=g.note||'';
    const label=site.replace(/[^a-zA-Z0-9._-]+/g,'_').slice(0,60);
    let next=0,done=0;
    const worker=async()=>{
     while(ctrl===task&&next<count){
      const n=next++,src=g.items[n];
      try{
       const r=/^cover\?v=[A-Za-z0-9_-]{11}$/.test(src)
        ?await fetch(src,{signal}):await fetch('asset',{method:'POST',body:src,signal});
       if(r.ok){
        const b=await r.blob();if(ctrl!==task)return;
        add(b,n,label)
       }
      }catch{if(signal.aborted)return}
      if(ctrl===task)text('photoStatus','Cargando imágenes · '+(++done)+' de '+count)
     }
    };
    await Promise.all(Array.from({length:Math.min(3,count)},worker))
   }
   if(ctrl!==task)return;
   const n=photos.filter(Boolean).length;
   if(!n)throw Error('La publicación se encontró, pero el sitio no entregó las imágenes. Prueba un enlace directo a la imagen.');
   text('photoStatus',site+' · '+n+(n===1?' imagen':' imágenes'));
   if(n<count)message='Se cargaron '+n+' de '+count+'. El sitio no entregó algunos archivos o superan el límite de tamaño.';
   note(message);grid.classList.toggle('single',n===1);visible('saveZip',n>1)
  }catch(e){
   if(ctrl!==task)return;
   text('photoStatus','Sin resultados');note(e.name==='TypeError'?'No se pudo contactar con la aplicación. Vuelve a abrirla.':e.message);
   visible('emptyPhotos',true)
  }finally{if(ctrl===task){task=null;running(false)}}
 }
 input.onkeydown=e=>{if(e.key==='Enter')find()};
 el('inspect').onclick=find;
 const fmt=el('imageFormat'),quality=el('photoQuality');
 let saving=false;
 const hints={
  original:'Conserva el archivo tal como lo entrega el sitio. Se aplica también al ZIP.',
  png:'Sin pérdida adicional y con transparencia. Se aplica también al ZIP.',
  jpeg:'Las zonas transparentes quedan blancas. Se aplica también al ZIP.',
  webp:'Permite ajustar el peso y conservar la transparencia. Se aplica también al ZIP.',
  bmp:'Sin compresión, con fondo blanco. Puede ocupar mucho espacio, incluso en el ZIP.'
 };
 function describe(){
  let hint=hints[fmt.value];
  if(fmt.value!=='original'&&photos.some(p=>p&&['image/gif','image/webp','image/png','image/avif'].includes(p.blob.type)))hint+=' Las animaciones se guardan como imagen fija.';
  text('formatHint',hint);
  visible('qualityChoice',['jpeg','webp'].includes(fmt.value))
 }
 fmt.onchange=describe;
 quality.oninput=()=>text('qualityValue',quality.value+' %');
 function bmp24(ctx,w,h){
  const stride=(w*3+3)&~3,bytes=stride*h;
  const buf=new Uint8Array(54+bytes),view=new DataView(buf.buffer);
  buf[0]=66;buf[1]=77;
  for(const [off,value] of [[2,buf.length],[10,54],[14,40],[18,w],[22,h],[34,bytes]])view.setUint32(off,value,true);
  view.setUint16(26,1,true);view.setUint16(28,24,true);
  for(let row=0;row<h;row+=64){
   const rows=Math.min(64,h-row);
   const pixel=ctx.getImageData(0,row,w,rows).data;
   let i=0;
   for(let y=0;y<rows;y++){
    let j=54+(h-1-row-y)*stride;
    for(let x=0;x<w;x++,i+=4){
     buf[j++]=pixel[i+2];buf[j++]=pixel[i+1];buf[j++]=pixel[i]
    }
   }
  }
  return new Blob([buf],{type:'image/bmp'})
 }
 async function encodePhoto(p,kind,q){
  if(kind==='original')return p;
  const mime='image/'+kind,canvas=document.createElement('canvas');
  let bitmap;
  try{
   if(p.img.naturalWidth*p.img.naturalHeight>40000000)throw Error('La imagen supera los 40 megapíxeles. Elige Original.');
   bitmap=await createImageBitmap(p.blob);
   const w=bitmap.width,h=bitmap.height;
   if(w*h>40000000)throw Error('La imagen supera los 40 megapíxeles. Elige Original.');
   canvas.width=w;canvas.height=h;
   const ctx=canvas.getContext('2d',{willReadFrequently:kind==='bmp'});
   if(kind==='jpeg'||kind==='bmp'){
    ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h)
   }
   ctx.drawImage(bitmap,0,0);
   const blob=kind==='bmp'?bmp24(ctx,w,h):await new Promise(resolve=>canvas.toBlob(resolve,mime,q));
   if(!blob||blob.type!==mime)throw Error('El navegador no pudo generar ese formato. Prueba otro o elige Original.');
   return {blob,name:p.name.replace(/\.[^.]+$/,'.'+suffix[mime])}
  }finally{bitmap?.close();canvas.width=canvas.height=1}
 }
 function downloadBlob(blob,name){
  const a=document.createElement('a'),href=URL.createObjectURL(blob);
  a.href=href;a.download=name;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(href),60000)
 }
 async function savePictures(one){
  if(saving)return;
  const batch=photos,kind=fmt.value,q=Number(quality.value)/100;
  const controls=[fmt,quality,el('saveZip'),...grid.querySelectorAll('button')];
  const label=one?one.button.lastChild:el('zipTitle');
  const old=label.textContent;
  saving=true;controls.forEach(btn=>btn.disabled=true);
  try{
   if(one){
    label.textContent='Guardando…';
    const out=await encodePhoto(one,kind,q);
    if(batch===photos)downloadBlob(out.blob,out.name)
   }else{
    const items=batch.filter(Boolean),files={};
    let size=0;
    for(const [i,p] of items.entries()){
     label.textContent='Preparando '+(i+1)+' de '+items.length;
     const out=await encodePhoto(p,kind,q);
     if(batch!==photos)return;
     size+=out.blob.size;
     if(size>256*1024*1024)throw Error('El ZIP supera los 256 MB. Guarda las imágenes por separado o elige un formato más ligero.');
     files[out.name]=new Uint8Array(await out.blob.arrayBuffer())
    }
    if(batch!==photos)return;
    const data=fflate.zipSync(files,{level:0});
    downloadBlob(new Blob([data],{type:'application/zip'}),'Cuatro-Peso-imagenes.zip')
   }
  }catch(e){
   if(batch===photos)note(e.constructor===Error?e.message:'No se pudo convertir la imagen. Prueba con Original.')
  }finally{
   saving=false;controls.forEach(btn=>btn.disabled=false);label.textContent=old
  }
 }
 el('saveZip').onclick=()=>savePictures(null);
 describe();
})();
