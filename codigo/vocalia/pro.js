'use strict'
// Output order of the Mega 53 waveform model. Family names are for filtering only.
const sources=['Acordeón','Guitarra acústica','Coros','Banjo','Bajo','Fagot','Campanas','Cuerdas frotadas','Metales','Violonchelo','Clarinete','Congas','Piano digital','Dobro','Contrabajo','Batería','Guitarra eléctrica','Flauta','Trompa','Glockenspiel','Guitarra','Armónica','Arpa','Clavecín','Hi-hat','Teclados','Bombo','Voz principal','Mandolina','Marimba','Oboe','Órgano','Percusión','Piano','Saxofón','Sitar','Caja','Cuerdas','Sintetizador','Pandereta','Timbales','Toms','Triángulo','Trombón','Trompeta','Tuba','Ukelele','Viola','Violín','Voces','Vientos','Campanas de viento','Viento madera']
const families={
 'Voces':[27,2,49],'Batería':[15,26,36,24,41],'Percusión':[32,11,6,19,29,39,40,42,51],
 'Bajos':[4,14],'Guitarras y arpa':[20,1,16,3,13,22,28,35,46],
 'Teclas y sintetizador':[33,12,38,25,0,23,31],'Cuerdas':[37,7,48,47,9],
 'Metales':[8,18,43,44,45],'Vientos':[50,52,5,10,17,21,30,34]
}
const parents=[[49,2,27],[20,1,16],[15,26,36,24,41],[37,7,48,47,9],[7,48,47,9],[25,33,12,31,23],[33,12],[8,18,43,44,45],[50,52,5,10,17,21,30,34,8,18,43,44,45],[52,5,10,17,30,34],[32,11,6,19,29,39,40,42,51]]
const chosen=new Set([27,2,4,15,16,1,33,38]),buttons=[]
const block=131072,G=1024**3
let machine={},suggestions=[],analysed=false,controller
const callPro=(mode,body,signal)=>fetch('professional?mode='+mode+'&model='+$('mode').value,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body,signal})
const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
const gb=b=>(b/G).toFixed(1).replace('.',',')+' GiB'
for(const [family,indices] of Object.entries(families)){
 $('family').add(new Option(family,family))
 for(const i of indices){
  const label=document.createElement('label'),input=document.createElement('input')
  input.type='checkbox';input.value=i;input.checked=chosen.has(i)
  input.onchange=()=>{if(input.checked)chosen.add(i);else chosen.delete(i);proUpdate()}
  label.append(input,document.createTextNode(sources[i]));$('parts').append(label)
  buttons[i]={input,label,family}
 }
}
function filterParts(){
 const term=normalize($('filter').value.trim()),family=$('family').value
 buttons.forEach(({label,family:f},i)=>label.hidden=!!((family&&f!==family)||!normalize(sources[i]).includes(term)))
}
$('filter').oninput=filterParts;$('family').onchange=filterParts
function selectParts(indices){
 chosen.clear();for(const i of indices)chosen.add(i)
 buttons.forEach(({input},i)=>input.checked=chosen.has(i))
 proUpdate()
}
$('selectAll').onclick=()=>selectParts(sources.map((_,i)=>i))
$('none').onclick=()=>selectParts([])
$('suggested').onclick=()=>selectParts(suggestions)

$('scan').onclick=()=>runPro(true)
function clearScan(){
 analysed=false;suggestions=[]
 for(const {label} of buttons)label.classList.remove('found')
}
const driverNames={dml:'DirectML',cpu:'CPU',cuda:'CUDA',rocm:'ROCm',vc:'Visual C++'}
const ultraSources=['Bajo','Batería','Otros','Voces','Guitarra','Piano']
const isUltra=()=>$('mode').value==='ultra'
const failedPairs=new Set(),passedPairs=new Set()
const pair=mode=>$('mode').value+'/'+mode
function tab(drivers){
 show('packs',!drivers);show('drivers',drivers);show('engine',!drivers)
 $('driversTab').setAttribute('aria-pressed',drivers)
 $('modelsTab').setAttribute('aria-pressed',!drivers)
}
$('driversTab').onclick=()=>tab(true)
$('modelsTab').onclick=()=>tab(false)
let afterVC=''
function installPack(id){
 if(['ultra','pro','cuda','rocm'].includes(id)&&machine.WinBuild&&!machine.VC&&$('autoVC').checked){
  afterVC=id;return models('install','vc')
 }
 models('install',id)
}
function drawDrivers(loading){
 const m=modelsReady
 show('needsVC',!!machine.WinBuild&&!machine.VC)
 $('autoVC').disabled=loading
 const details=(machine.GPUs||[]).map(g=>g.Name+' · '+gb(g.VRAM)+' VRAM')
 $('gpuName').textContent=details.join(' / ')||machine.GPU||'Procesador local'
 $('ram').textContent=machine.RAM?gb(machine.RAM)+' de RAM · '+gb(machine.Free)+' libres':'RAM sin identificar'
 $('included').textContent=m.native?'Instalados':'Compartidos'
 $('nativeNote').textContent=machine.GPU?'DirectML usará '+machine.GPU+'. Se incluye con Ultra y Profesional.':'CPU incluida con Ultra y Profesional. Sin GPU detectada.'
 $('recommend').textContent=(machine.RAM>=15*G?'Recomendado · ':'')+'6 pistas · Voces, batería, bajo, guitarra, piano y otros'
 const names={cuda:'2,90 GB · NVIDIA · CUDA 12.8',rocm:'2,22 GB · Radeon · Windows 11'}
 for(const id of ['cuda','rocm']){
  const b=$(id),ok=id==='cuda'?machine.CUDA:machine.ROCm
  b.disabled=loading||(!ok&&!m[id])
  b.textContent=m[id]?'Desinstalar':'Instalar '+driverNames[id]
  b.className=m[id]?'remove':ok?'primary':''
  $(id+'Note').textContent=ok?names[id]:id==='cuda'?'Requiere gráfica NVIDIA y controlador compatible.':'Requiere Windows 11 y una Radeon admitida. RX 7600 sin soporte oficial para este paquete.'
  b.onclick=()=>{
   if(!m[id])return installPack(id)
   removeId=id
   $('warning').textContent='Se quitará '+driverNames[id]+' y su entorno privado de Vocalia. Se conservarán todos los modelos, controladores y canciones.'
   $('confirm').showModal()
  }
  $('device').querySelector('[value="'+id+'"]').disabled=!(ok&&m[id])
 }
 $('device').querySelector('[value="dml"]').disabled=!machine.GPU
 if($('device').selectedOptions[0]?.disabled)$('device').value='auto'
 $('vc').disabled=loading||!machine.WinBuild||machine.VC
 $('vc').textContent=machine.VC?'Instalado':'Instalar'
 $('vc').onclick=()=>models('install','vc')
 $('later').className=installed?'primary':''
}
async function inspectMachine(){
 try{
  machine=await (await callPro('info')).json()
  drawDrivers(!!currentDownload);proUpdate()
 }catch{$('gpuName').textContent='No se pudo consultar el equipo. Puedes usar CPU.'}
}
let currentDownload=''
inspectMachine()
function preferred(){
 const choice=$('device').value
 if(choice!=='auto')return choice
 for(const mode of ['cuda','rocm','dml']){
  if(failedPairs.has(pair(mode)))continue
  if(mode==='dml'&&(!machine.GPU||machine.VRAM<5*G||(!isUltra()&&!passedPairs.has(pair(mode)))))continue
  if(mode==='cuda'&&!(modelsReady.cuda&&machine.CUDA))continue
  if(mode==='rocm'&&!(modelsReady.rocm&&machine.ROCm))continue
  return mode
 }
 return 'cpu'
}
function diagnose(text,ok=false){
 $('diagnosis').textContent=text
 $('diagnosis').classList.toggle('ok',ok)
}
$('device').onchange=()=>{diagnose('');proUpdate()}
let probing=false
$('probe').onclick=async()=>{
 if(probing){abortPro();return}
 if(busy||controller)return
 const mode=preferred(),n=isUltra()?6:53
 const input=new Uint8Array(n+8*block)
 const signal=new Float32Array(2*block)
 for(let i=0;i<block;i++)signal[i]=signal[i+block]=.08*Math.sin(i*440*2*Math.PI/rate)
 input.set(new Uint8Array(signal.buffer),n)
 const job=controller=new AbortController()
 probing=true;lock(true);proUpdate()
 $('probe').textContent='Cancelar prueba'
 diagnose('Probando '+driverNames[mode]+' con audio sintético local. La primera carga puede tardar unos minutos.')
 try{
  const res=await callPro(mode,input,job.signal)
  if(!res.ok)throw Error((await res.text()).trim())
  const values=new Float32Array(await res.arrayBuffer())
  if(values.length!==n||!values.every(Number.isFinite)||Math.max(...values)<=0)throw Error('Salida de audio inválida')
  passedPairs.add(pair(mode));failedPairs.delete(pair(mode))
  diagnose(driverNames[mode]+' completó la prueba de audio en '+packs[$('mode').value][0]+'.',true)
 }catch(e){
  if(job.signal.aborted)diagnose('Prueba cancelada.')
  else{failedPairs.add(pair(mode));diagnose(e.message+' · Elige CPU o Automático.')}
 }finally{
  if(controller===job)controller=null
  probing=false;$('probe').textContent='Probar motor';lock(false)
 }
}
function proUpdate(){
 if(!['ultra','pro'].includes($('mode').value)||!modelsReady[$('mode').value])return
 show('megaControls',!isUltra());show('scan',!isUltra())
 $('device').disabled=busy;$('quality').disabled=busy
 $('probe').disabled=busy&&!probing
 $('machine').textContent=[machine.GPU,machine.VRAM?gb(machine.VRAM)+' VRAM':'',machine.RAM?gb(machine.RAM)+' RAM':'','Motor · '+driverNames[preferred()]].filter(Boolean).join(' · ')
 if(isUltra()){$('separate').disabled=busy;return}
 const bytes=original?original.length*8*chosen.size:0
 const budget=machine.Free?Math.max(G*.35,(machine.Free-6*G)*.64):G*2
 const warn=[]
 if(machine.Free&&machine.Free<9*G)warn.push('Hay menos de 9 GiB libres. Si falta memoria, usa Multipista.')
 if(bytes>budget)warn.push('La selección puede agotar la memoria. Prueba con menos pistas o un fragmento más corto.')
 if(parents.some(([p,...kids])=>chosen.has(p)&&kids.some(k=>chosen.has(k))))warn.push('La selección incluye grupos y componentes que se solapan.')
 if(analysed)warn.push(suggestions.length?'El punto verde marca una sugerencia. Revisa la selección.':'No se encontraron señales claras. Elige las pistas manualmente.')
 $('count').textContent=chosen.size+' de 53 categorías'
 $('memory').textContent=original?'Memoria adicional para las pistas ≈ '+(bytes<G/10?mb(bytes):gb(bytes)):'Abre una canción para detectar instrumentos.'
 $('notice').textContent=warn.join(' ')
 $('suggested').disabled=busy||!suggestions.length
 $('separate').disabled=busy||!chosen.size
 $('scan').disabled=busy||!original
}
function abortPro(){
 if(controller){controller.abort();controller=null;callPro('stop').catch(()=>{})}
}
function identify(energies){
 const peak=Math.max(...energies),ids=new Set()
 for(let i=0;i<planesCount;i++)if(energies[i]>Math.max(.00015,peak*.04))ids.add(i)
 for(const [parent,...kids] of parents)if(kids.some(i=>ids.has(i)))ids.delete(parent)
 suggestions=[...ids];analysed=true
 buttons.forEach(({label},i)=>label.classList.toggle('found',ids.has(i)))
 $('filter').value='';$('family').value='';filterParts()
 if(ids.size)selectParts(ids)
}
const planesCount=sources.length
async function runPro(scan){
 const ultra=isUltra(),planesCount=ultra?6:53
 if(!original||busy||(ultra&&scan)||(!ultra&&!scan&&!chosen.size))return
 const job=controller=new AbortController()
 beginJob()
 const ids=ultra?[0,1,2,3,4,5]:scan?[]:[...chosen].sort((a,b)=>a-b)
 const src=channelsOf(original),n=original.length
 const fade=$('quality').value==='fast'?block/8:block/2,step=block-fade
 const positions=[]
 if(scan){
  const count=Math.min(3,Math.max(1,Math.floor(n/block)))
  for(let i=0;i<count;i++)positions.push(Math.max(0,Math.floor((i+.5)*n/count-block/2)))
 }else for(let pos=0;;pos+=step){positions.push(pos);if(pos+block>=n)break}
 let mode=preferred(),fallback=''
 try{
  const buffers=ids.map(()=>stereo()),energy=new Float32Array(planesCount)
  const input=new Uint8Array(planesCount+8*block),samples=new Float32Array(block*2)
  for(const i of ids)input[i]=1
  for(let k=0;k<positions.length;k++){
   const pos=positions[k],size=Math.min(block,n-pos)
   samples.fill(0)
   for(let c=0;c<2;c++)samples.set(src[c].subarray(pos,pos+size),c*block)
   input.set(new Uint8Array(samples.buffer),planesCount)
   const label=(scan?'Análisis':'Separación')+' · '+(k+1)+' de '+positions.length
   report((k?'':'Cargando '+(ultra?'Ultra':'Mega 53')+' · ')+label+' · '+driverNames[mode],k?100*k/positions.length:null)
   let res=await callPro(mode,input,job.signal)
   if(!res.ok&&mode!=='cpu'&&res.status===503&&$('device').value==='auto'){
    fallback=(await res.text()).trim()
    failedPairs.add(pair(mode));diagnose(fallback+' · Se reintentó en CPU.')
    mode='cpu';report('GPU no disponible · Reintentando en CPU',null)
    res=await callPro(mode,input,job.signal)
   }
   if(!res.ok){
    const err=(await res.text()).trim()
    throw Error(fallback?fallback+' · CPU · '+err:err)
   }
   const y=new Float32Array(await res.arrayBuffer())
   if(controller!==job)return
   if(y.length!==planesCount+ids.length*block*2)throw Error('El motor devolvió un bloque incompleto.')
   if(scan){
    for(let j=0;j<planesCount;j++)energy[j]=Math.max(energy[j],y[j])
   }else buffers.forEach((buf,t)=>{
    for(let c=0;c<2;c++){
     const dst=buf.getChannelData(c),base=planesCount+(2*t+c)*block
     const cross=k?Math.min(fade,size):0
     for(let j=0;j<cross;j++){
      const w=.5-.5*Math.cos(Math.PI*(j+1)/fade)
      dst[pos+j]+=w*(y[base+j]-dst[pos+j])
     }
     dst.set(y.subarray(base+cross,base+size),pos+cross)
    }
   })
  }
  if(scan)identify(energy)
  else await callPro('stop',null,job.signal)
  if(controller!==job)return
  controller=null;endJob()
  if(!scan){
   render(buffers,ultra?ultraSources:ids.map(i=>sources[i]))
   $('metadata').textContent+=' · '+driverNames[mode]
   if(fallback)$('error').textContent='Se usó CPU. '+fallback
  }
 }catch(e){
  if(controller!==job)return
  abortPro();endJob(e instanceof RangeError?'Memoria insuficiente. Reduce el número de pistas.':e.message)
 }
}
