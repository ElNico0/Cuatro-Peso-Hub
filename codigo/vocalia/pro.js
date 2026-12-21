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
let machine={},suggestions=[],analysed=false,controller,rememberCPU=false
const callPro=(mode,body,signal)=>fetch('professional?mode='+mode,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body,signal})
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
$('device').onchange=()=>{rememberCPU=false;proUpdate()}
$('scan').onclick=()=>runPro(true)
function clearScan(){
 analysed=false;suggestions=[]
 for(const {label} of buttons)label.classList.remove('found')
}
const backendNames={cpu:'CPU',dml:'DirectML',cuda:'NVIDIA CUDA',rocm:'AMD ROCm (MIGraphX)'}
const supported=b=>Array.isArray(machine.Backends)&&machine.Backends.includes(b)
const readyBackend=b=>b==='cpu'||b==='dml'?!!modelsReady.native:!!modelsReady['native-'+b]
function preferred(){
 const sel=$('device').value
 if(sel==='cpu'||rememberCPU)return 'cpu'
 if(sel!=='auto'&&supported(sel))return sel
 if(supported('cuda')&&readyBackend('cuda')&&(!machine.VRAM||machine.VRAM>=5*G))return 'cuda'
 if(supported('rocm')&&readyBackend('rocm')&&(!machine.VRAM||machine.VRAM>=5*G))return 'rocm'
 if(supported('dml')&&machine.VRAM>=5*G)return 'dml'
 return 'cpu'
}
function proUpdate(){
 if($('mode').value!=='pro'||!modelsReady.pro)return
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
 const mode=preferred()
 const labelMode=mode==='cpu'?'Usará CPU':'Intentará '+backendNames[mode]+(readyBackend(mode)?'':' (opcional · instálalo en Gestionar IA)')
 $('machine').textContent=[machine.GPU,machine.VRAM?gb(machine.VRAM)+' de video':'',machine.Free?gb(machine.Free)+' de RAM libre al abrir':'',labelMode].filter(Boolean).join(' · ')
 $('suggested').disabled=busy||!suggestions.length
 $('separate').disabled=busy||!chosen.size
 $('scan').disabled=busy||!original
}
callPro('info').then(r=>r.json()).then(info=>{
 machine=info
 for(const id of ['dml','cuda','rocm']){
  const opt=$('device').querySelector('[value="'+id+'"]')
  if(opt)opt.disabled=!(Array.isArray(info.Backends)&&info.Backends.includes(id))
 }
 proUpdate()
}).catch(()=>{})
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
 if(!original||busy||(!scan&&!chosen.size))return
 const job=controller=new AbortController()
 beginJob()
 const ids=scan?[]:[...chosen].sort((a,b)=>a-b)
 const src=channelsOf(original),n=original.length
 const fade=$('quality').value==='fast'?block/8:block/2,step=block-fade
 const positions=[]
 if(scan){
  const count=Math.min(3,Math.max(1,Math.floor(n/block)))
  for(let i=0;i<count;i++)positions.push(Math.max(0,Math.floor((i+.5)*n/count-block/2)))
 }else for(let pos=0;;pos+=step){positions.push(pos);if(pos+block>=n)break}
 let mode=preferred()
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
   report((k?'':'Cargando Mega 53 · ')+label+' · '+backendNames[mode],k?100*k/positions.length:null)
   let res=await callPro(mode,input,job.signal)
   if(!res.ok&&mode!=='cpu'&&(res.status===503||res.status===409)){
    const prev=backendNames[mode]
    mode=(mode!=='dml'&&supported('dml'))?'dml':'cpu'
    if(mode==='cpu')rememberCPU=true
    report(prev+' no disponible · Reintentando en '+backendNames[mode],null)
    res=await callPro(mode,input,job.signal)
    if(!res.ok&&mode!=='cpu'&&(res.status===503||res.status===409)){
     mode='cpu';rememberCPU=true;report('GPU no disponible · Reintentando en CPU',null)
     res=await callPro(mode,input,job.signal)
    }
   }
   if(!res.ok)throw Error((await res.text()).trim())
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
   render(buffers,ids.map(i=>sources[i]))
   $('metadata').textContent+=' · '+backendNames[mode]
  }
 }catch(e){
  if(controller!==job)return
  abortPro();endJob(e instanceof RangeError?'Memoria insuficiente. Reduce el número de pistas.':e.message)
 }
}
