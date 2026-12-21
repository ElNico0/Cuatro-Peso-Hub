'use strict';
const $=id=>document.getElementById(id),txt=(id,s)=>$(id).textContent=s,show=(id,b)=>$(id).hidden=!b;
let mode='youtube',artMode='thumb',thumb=null,userArt=null,rate=192,media=null,activeID='',autoTitle='',autoArtist='',metadataJob=null,conversion=null,timer,objectURL='',busy=false;
const clean=s=>s.replace(/[\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim().slice(0,200);
let format='mp4',link=null,originalURL='',generation=0;
function preview(){
 const local=mode==='local'&&media&&format!=='mp3', gif=local&&media.type==='image/gif';
 $('localView').pause();
 for(const id of ['localView','localGif','poster'])show(id,false);
 if(local){
  const el=$(gif?'localGif':'localView');
  el.onerror=()=>{if(el.getAttribute('src')===originalURL)el.hidden=true};
  if(el.getAttribute('src')!==originalURL)el.src=originalURL;
  el.hidden=false;
 }else if(mode==='youtube'&&thumb&&format!=='mp3'){
  const c=$('poster');c.width=thumb.width;c.height=thumb.height;c.getContext('2d').drawImage(thumb,0,0);show('poster',true)
 }
}
function refresh(){
 const music=format==='mp3',gif=format==='gif',cap=format.toUpperCase();
 for(const b of document.querySelectorAll('[data-format]'))b.setAttribute('aria-pressed',b.dataset.format===format);
 show('music',music);show('artPanel',music);show('visual',!music);show('gifOpts',gif);show('videoOpts',!gif);
 $('visual').classList.toggle('gif',gif);txt('badge',cap);txt('visualTitle',gif?'Ajustes del GIF':'Ajustes de video');
 txt('titleLabel',music?'Título':'Nombre del archivo');$('title').placeholder=music?'Nombre de la canción':'Nombre automático';
 txt('action',(mode==='local'?'Convertir a ':gif?'Crear ':'Obtener ')+cap);
 txt('fileNote',music&&activeID?'Se conservan los datos y la miniatura que cargaste.':music?'MP3, WAV, M4A, FLAC, MP4, WebM y otros.':'MP4, WebM, MOV, MKV, GIF y otros. Hasta 2 GB.');
 if(link&&mode==='youtube'&&!pending)linkStatus();
 paint();preview()
}
function linkStatus(){
 if(!link)return;
 if(link.Site==='YouTube'&&format==='mp3'&&!thumb)status('No se encontró la miniatura. Puedes elegir tu imagen.');
 else status(link.Site+' · Enlace reconocido'+(format==='mp3'&&link.Site!=='YouTube'?' · Puedes añadir una portada.':''))
}
for(const b of document.querySelectorAll('[data-format]'))b.onclick=()=>{format=b.dataset.format;errorMsg('');refresh()};
function status(s,bad=false){txt('meta',s);$('meta').classList.toggle('bad',bad);show('meta',!!s)}
function errorMsg(s,alt=false){txt('error',s);show('error',!!s);show('fallback',!!s&&alt)}
function toggle(id,b){$(id).setAttribute('aria-pressed',String(b))}
function caption(){
 txt('caption',$('title').value.trim()||'Título de la canción');
 txt('byline',$('artist').value.trim()||'Artista');
}
for(let id of ['title','artist'])$(id).addEventListener('input',caption);
function setMode(m){
 mode=m;errorMsg('');toggle('youtube',m==='youtube');toggle('local',m==='local');show('ytPane',m==='youtube');show('filePane',m==='local');
 refresh()
}
$('youtube').onclick=()=>setMode('youtube');$('local').onclick=()=>setMode('local');
$('fallback').onclick=()=>{setMode('local');$('media').click()};
$('chooseMedia').onclick=()=>$('media').click();
function loadMedia(file){
 if(!file)return;errorMsg('');
 if(file.size>2*1024**3||!file.size){errorMsg('Elige un archivo de audio o video de hasta 2 GB.');return}
 if(originalURL)URL.revokeObjectURL(originalURL);originalURL=URL.createObjectURL(file);media=file;preview();txt('filename',file.name);
 if(!$('title').value.trim()||(!activeID&&$('title').value===autoTitle))$('title').value=autoTitle=clean(file.name.replace(/\.[^.]+$/,''));
 caption()
}
$('media').onchange=()=>{loadMedia($('media').files[0]);$('media').value=''};
function selected(){return artMode==='thumb'?thumb:userArt}
function paint(){
 const src=selected(),c=$('art'),enabled=$('attach').checked;
 document.querySelector('.artspace').classList.toggle('dim',!enabled);
 toggle('thumb',artMode==='thumb');toggle('custom',artMode==='custom');
 show('art',!!src);show('cropLine',!!src&&enabled);
 txt('uploadText',userArt?'Cambiar imagen':'Elegir imagen');
 show('attachLabel',!!src);
 if(!src){
  txt('coverInfo',!enabled?'El MP3 se guardará sin portada.':artMode==='custom'||mode==='local'||(link&&link.Site!=='YouTube')?'Elige una imagen JPG, PNG, WebP, AVIF o BMP.':'Al cargar el enlace, usaremos la miniatura del video como portada.');return
 }
 const w=src.width,h=src.height,crop=$('crop').checked;
 const iw=crop?Math.min(w,h):w,ih=crop?iw:h,k=Math.min(1,1600/Math.max(iw,ih));
 c.width=Math.max(1,Math.round(iw*k));c.height=Math.max(1,Math.round(ih*k));
 const x=c.getContext('2d');x.imageSmoothingQuality='high';x.fillStyle='#101014';x.fillRect(0,0,c.width,c.height);
 x.drawImage(src,(w-iw)/2,(h-ih)/2,iw,ih,0,0,c.width,c.height);
 txt('coverInfo',enabled?'Se incrustará en el MP3 · '+c.width+' × '+c.height+' px':'El MP3 se guardará sin portada.')
}
async function picture(file){
 if(!file)return;
 try{
  if(file.size>32*1024*1024)throw Error();
  const bitmap=await createImageBitmap(file);
  userArt?.close();userArt=bitmap;artMode='custom';$('attach').checked=true;errorMsg('');paint();
 }catch{errorMsg('No se pudo leer la portada. Prueba una imagen PNG o JPG de hasta 32 MB.')}
}
$('photo').onchange=()=>{picture($('photo').files[0]);$('photo').value=''};
$('picture').onclick=()=>$('photo').click();
$('custom').onclick=()=>{if(!userArt)return $('photo').click();artMode='custom';$('attach').checked=true;paint()};
$('thumb').onclick=()=>{artMode='thumb';$('attach').checked=true;paint();if(!thumb){if(activeID)fetchMeta(true);else{setMode('youtube');$('url').focus();status('La miniatura automática requiere un enlace de YouTube. También puedes elegir tu imagen.')}}};
$('remove').onclick=()=>{if(artMode==='custom'){userArt?.close();userArt=null;artMode='thumb';if(!thumb)$('attach').checked=false}else $('attach').checked=false;paint()};
$('crop').onchange=paint;$('attach').onchange=paint;
function setRate(r){rate=r;document.querySelectorAll('[data-rate]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.rate===rate))}
document.querySelectorAll('[data-rate]').forEach(b=>b.onclick=()=>setRate(+b.dataset.rate));
function clearLink(){
 generation++;link=null;pending=null;metadataJob?.abort();metadataJob=null;activeID='';thumb?.close();thumb=null;
 if($('title').value===autoTitle)$('title').value='';
 if($('artist').value===autoArtist)$('artist').value='';
 autoTitle=autoArtist='';caption();paint();preview();status('');txt('load','Cargar')
}
let pending=null;
function fetchMeta(force=false){
 clearTimeout(timer);
 const raw=$('url').value.trim();
 if(!force&&pending)return pending;
 if(!force&&link)return Promise.resolve();
 metadataJob?.abort();const serial=++generation;
 const ctrl=metadataJob=new AbortController();
 const to=setTimeout(()=>ctrl.abort(),18000);txt('load','Cargando…');status('Revisando el enlace…');errorMsg('');
 pending=(async()=>{
 const res=await fetch('link',{method:'POST',body:raw,signal:ctrl.signal});
 if(!res.ok)throw Error((await res.text()).trim());
 const data=await res.json();if(serial!==generation)return;
 link=data;
 if(data.Site!=='YouTube'){
  if(!$('title').value.trim()||$('title').value===autoTitle)$('title').value=autoTitle=data.Site+' - '+data.ID;
  caption();paint();linkStatus();return
 }
 const id=activeID=data.ID;
 status('Buscando los datos y la miniatura…');
 const get=async path=>{const r=await fetch(path+'?v='+id,{signal:ctrl.signal});if(!r.ok)throw Error();return r};
 await Promise.allSettled([get('meta').then(r=>r.json()).then(d=>{
  if(ctrl!==metadataJob)return;
  let t=clean(d.title||''),a=clean(d.author_name||'').replace(/ - Topic$/i,'');
  const match=t.match(/^(.{1,90}?)\s+[-–—]\s+(.+)$/);
  if(match){a=match[1];t=match[2]}
  if(!$('title').value.trim()||$('title').value===autoTitle)$('title').value=autoTitle=t;
  if(!$('artist').value.trim()||$('artist').value===autoArtist)$('artist').value=autoArtist=a;
  caption()
 }),get('cover').then(r=>r.blob()).then(b=>createImageBitmap(b)).then(i=>{
  if(ctrl!==metadataJob){i.close();return}thumb?.close();thumb=i;paint();preview()
 })]);
 if(serial===generation)linkStatus()
 })().catch(e=>{if(serial===generation)status(e.name==='TypeError'?'Vuelve a abrir Melodia Cuatro Peso.':e.name==='AbortError'?'Carga cancelada.':e.message,true)})
 .finally(()=>{clearTimeout(to);if(serial===generation){txt('load','Cargar');pending=null}});
 return pending
}
$('load').onclick=()=>fetchMeta(true);
$('url').oninput=()=>{clearTimeout(timer);errorMsg('');clearLink();if($('url').value.trim())timer=setTimeout(fetchMeta,380)};
$('url').onkeydown=e=>{if(e.key==='Enter')fetchMeta(true)};
$('reset').onclick=()=>{
 clearTimeout(timer);clearLink();pending=null;media=null;if(originalURL)URL.revokeObjectURL(originalURL);originalURL='';$('localView').removeAttribute('src');$('localView').load();$('localGif').removeAttribute('src');userArt?.close();userArt=null;artMode='thumb';
 for(const key of ['url','artist','title','album'])$(key).value='';
 $('start').value=0;$('duration').value='';for(const k of ['fps','size','resolution'])$(k).selectedIndex=0;refresh();
 $('attach').checked=true;$('crop').checked=false;setRate(192);txt('filename','Seleccionar archivo');errorMsg('');caption();paint()
};
function lock(b){
 busy=b;show('create',!b);show('progress',b);
 document.querySelectorAll('.workspace button:not(#cancel),.workspace input,.workspace select').forEach(el=>el.disabled=b)
}
function trackName(){
 let name=[format==='mp3'?$('artist').value.trim():'',$('title').value.trim()||link?.ID||(format==='mp3'?'Audio':'Video')].filter(Boolean).join(' - ');
 name=name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').trim().slice(0,150).replace(/[ .]+$/,'');
 if(/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name))name='Audio - '+name;
 return (name.replace(/\.(mp3|mp4|gif)$/i,'')||'Melodia Cuatro Peso')+'.'+format
}
$('cancel').onclick=()=>{conversion?.abort();metadataJob?.abort()};
$('create').onclick=async()=>{
 if(busy)return;errorMsg('');
 if(mode==='local'&&!media){$('media').click();return}
 if(format==='gif'&&(! $('start').reportValidity()||!$('duration').reportValidity()))return;
 $('localView').pause();lock(true);txt('progressText','Preparando el archivo…');
 const ctrl=conversion=new AbortController(),cap=format.toUpperCase();
 let poll;
 try{
  if(mode==='youtube'){
   await fetchMeta();if(!link)return
  }else if(pending&&format==='mp3')await pending;
  if(ctrl.signal.aborted)return;
  const form=new FormData();
  if(mode==='youtube')form.append('url',link.URL);else form.append('media',media,'media.bin');
  form.append('format',format);
  if(format==='gif')for(const k of ['start','duration','size','fps'])form.append(k,$(k).value);
  if(format==='mp4')form.append('resolution',$('resolution').value);
  for(const k of ['title','artist','album'])form.append(k,$(k).value.trim());
  form.append('rate',rate);
  let art=null;
  if(format==='mp3'&&$('attach').checked&&selected()){

   art=await new Promise(r=>$('art').toBlob(r,'image/jpeg',.94));if(!art)throw Error('Elige otra imagen de portada.');
   form.append('art',art,'front.jpg')
  }
  txt('progressText',mode==='youtube'?'Descargando de '+link.Site+'…':'Convirtiendo…');
  poll=setInterval(async()=>{try{const s=await (await fetch('status')).text();if(ctrl===conversion&&s==='3')txt('progressText','Creando '+cap+'…');if(ctrl===conversion&&s==='4')txt('progressText','Preparando la descarga…')}catch{}},700);
  const res=await fetch('convert',{method:'POST',body:form,signal:ctrl.signal});
  if(!res.ok)throw Error((await res.text()).trim()||'No se pudo convertir el archivo.');
  const output=await res.blob();
  if(output.type!==({mp4:'video/mp4',gif:'image/gif',mp3:'audio/mpeg'})[format]||!output.size)throw Error('No se generó el archivo.');
  if(objectURL)URL.revokeObjectURL(objectURL);objectURL=URL.createObjectURL(output);
  const target=({mp3:'player',mp4:'movie',gif:'motion'})[format];
  for(const k of ['player','movie','motion'])show(k,k===target);
  $(target).src=objectURL;$('save').href=objectURL;$('save').download=trackName();
  txt('ready','Tu '+cap+' está listo');txt('saveLabel','Guardar '+cap);
  txt('outName',trackName());txt('outInfo',cap+' · '+(output.size/1048576).toFixed(2).replace('.',',')+' MB'+(format==='mp3'?' · '+rate+' kbps · '+(art?'Con portada':'Sin portada'):''));
  if(art)$('finalArt').src=$('art').toDataURL('image/jpeg',.88);
  show('finalArt',!!art);$('result').showModal()
 }catch(e){
  if(!ctrl.signal.aborted)errorMsg(e.name==='TypeError'?'Se perdió la conexión local. Vuelve a abrir Melodia Cuatro Peso.':e.message,mode==='youtube'&&(!e.message.includes('imagen')))
 }finally{clearInterval(poll);lock(false);conversion=null}
};
$('result').onclose=()=>{
 for(const k of ['player','movie']){$(k).pause();$(k).removeAttribute('src');$(k).load()}
 $('motion').removeAttribute('src');$('save').removeAttribute('href');URL.revokeObjectURL(objectURL);objectURL=''
};
$('closeResult').onclick=$('again').onclick=()=>$('result').close();
$('help').onclick=()=>$('guide').showModal();$('closeGuide').onclick=()=>$('guide').close();
window.addEventListener('dragover',e=>e.preventDefault());
window.addEventListener('drop',e=>{
 e.preventDefault();if(busy||document.querySelector('dialog[open]'))return;
 for(const f of e.dataTransfer.files){
  if(f.type.startsWith('image/')&&f.type!=='image/gif'){format='mp3';refresh();picture(f)}else{setMode('local');loadMedia(f)}
 }
});
$('exit').onclick=()=>parent.postMessage('library',location.origin);
refresh()
