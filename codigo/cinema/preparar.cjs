'use strict'
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto'),{spawn}=require('node:child_process')
const win=process.platform==='win32'
const bin=tool=>win?path.resolve(__dirname,'../../apps/melodia/bin',tool+'.exe'):tool
const labels={amd:'AMD AMF',nvidia:'NVIDIA NVENC',cpu:'CPU · x264'}
function run(tool,args,signal,progress){
 return new Promise((resolve,reject)=>{
  let result='',error='',pending=''
  const p=spawn(bin(tool),args,{signal,windowsHide:true,stdio:['ignore','pipe','pipe']})
  let failure
  p.on('error',e=>{failure=e})
  p.stderr.on('data',b=>error=(error+b).slice(-4096))
  p.stdout.on('data',b=>{
   if(!progress){result=(result+b).slice(-1e6);return}
   const lines=(pending+b).split('\n');pending=lines.pop()
   for(const line of lines){const [k,v]=line.trim().split('=');progress(k,v)}
  })
  p.on('close',code=>failure?reject(failure):code===0?resolve(result):reject(Error(/no space left|disk full/i.test(error)?'No queda espacio en disco.':'Falló '+tool+'.')))
 })
}
const enc=mode=>mode==='amd'?['-c:v','h264_amf','-usage','transcoding','-quality','speed','-rc','vbr_peak']:mode==='nvidia'?['-c:v','h264_nvenc','-preset','p1','-tune','ll','-rc','vbr']:['-c:v','libx264','-preset','veryfast','-threads','0','-sc_threshold','0']
async function detect(mode,signal){
 if(mode==='cpu')return true
 try{await run('ffmpeg',['-v','error','-f','lavfi','-i','color=size=1280x720:rate=30','-frames:v','3',...enc(mode),'-b:v','3M','-maxrate','4M','-bufsize','6M','-f','null','-'],signal);return true}catch{return false}
}
async function prepare({file,mode='auto',quality='quick',root=process.cwd(),signal,update=()=>{}}){
 if(!['auto',...Object.keys(labels)].includes(mode)||!['quick','multi','720','1080','2160'].includes(quality))throw Error('Perfil inválido.')
 if(!path.isAbsolute(file)||!fs.statSync(file).isFile()||!/[.](mp4|webm|mkv|mov|avi|m4v|ts|mts|wmv|mpg|mpeg|flv)$/i.test(file))throw Error('Selecciona un archivo de video local.')
 const title=path.parse(file).name.replace(/[\x00-\x1f]/g,' ').slice(0,96)
 const id=randomUUID(),catalog=path.join(root,'cine','catalogo'),temp=path.join(catalog,'.tmp-'+id)
 const common=['-nostdin','-hide_banner','-v','error','-y']
 const input=['-protocol_whitelist','file,pipe','-i',file]
 const data=JSON.parse(await run('ffprobe',['-v','error','-of','json','-show_entries','format=duration:stream=codec_type,width,height:stream_disposition=attached_pic:stream_tags=rotate:stream_side_data=rotation',...input],signal))
 const v=data.streams.find(x=>x.codec_type==='video'&&!x.disposition?.attached_pic)
 const sound=data.streams.some(x=>x.codec_type==='audio'),duration=Number(data.format.duration)
 if(!v||!Number.isFinite(duration)||duration<=0)throw Error('El video no tiene una duración válida.')
 const rotated=Math.abs(Number(v.side_data_list?.find(t=>t.rotation!=null)?.rotation||v.tags?.rotate||0))%180===90
 const w=rotated?v.height:v.width,h=rotated?v.width:v.height
 const heights=quality==='multi'?[480,720,1080].filter(n=>n<=h):[Math.min(h,Number(quality)||1080)]
 if(!heights.length)heights.push(h)
 const levels=heights.map(n=>{
  const f=Math.min(1,n/h,Math.ceil(n*16/9)/w)
  const width=Math.max(2,2*Math.round(w*f/2)),height=Math.max(2,2*Math.round(h*f/2))
  return {width,height,rate:height<=480?1450:height<=720?3100:height<=1080?6000:18000}
 }).filter((x,i,a)=>a.findIndex(y=>y.height===x.height)===i)
 const candidates=mode==='auto'?['amd','nvidia','cpu']:[mode]
 let used='',elapsed=0,speed='',reason=''
 for(const m of candidates){
  signal?.throwIfAborted()
  update({title,phase:'Probando '+labels[m],percent:0,engine:labels[m]})
  if(!await detect(m,signal)){
   reason=labels[m]+' no está disponible. Revisa el controlador o elige Automático.'
   if(mode==='auto')update({title,engine:labels[m],phase:'Siguiente motor',percent:0,warning:labels[m]+' no está disponible.'})
   continue
  }
  for(const hw of m==='cpu'?['']:m==='amd'?['amf','d3d11va','']:['cuda','']){
   signal?.throwIfAborted()
   const engine=labels[m]+({amf:' + VPP',d3d11va:' + D3D11VA',cuda:' + CUDA'}[hw]||'')
   try{
    fs.mkdirSync(temp,{recursive:true})
    elapsed=0;speed=''
    const args=[...common,'-progress','pipe:1','-stats_period','0.5',...(hw?(hw==='d3d11va'?['-hwaccel',hw]:['-hwaccel',hw,'-hwaccel_output_format',hw]):[]),...input]
    for(const {width,height,rate} of levels){
     const base=path.join(temp,'v'+height)
     const vf=hw==='amf'?'vpp_amf='+width+':'+height+':format=yuv420p,setsar=1':hw==='cuda'?'scale_cuda='+width+':'+height+':format=nv12,setsar=1':'scale='+width+':'+height+':flags=fast_bilinear,setsar=1,format=yuv420p'
     args.push('-map','0:V:0','-vf',vf,'-r','30')
     if(sound)args.push('-map','0:a:0','-c:a','aac','-ac','2','-ar','48000','-b:a','128k')
     else args.push('-an')
     args.push(...enc(m),'-b:v',rate+'k','-maxrate',Math.ceil(rate*1.2)+'k','-bufsize',2*rate+'k','-g','120','-force_key_frames','expr:gte(t,n_forced*4)','-f','hls','-hls_time','4','-hls_playlist_type','vod','-hls_flags','independent_segments','-hls_segment_filename',base.replaceAll('%','%%')+'_%06d.ts',base+'.m3u8')
    }
    const report=()=>update({title,engine,phase:'Convirtiendo',percent:Math.min(99,Math.max(0,Math.floor(elapsed*100/duration))),speed})
    report()
    await run('ffmpeg',args,signal,(k,value)=>{
     if(k==='out_time_us')elapsed=Number(value)/1e6||0
     if(k==='speed'){speed=value.trim();report()}
    })
    used=engine;break
   }catch(e){
    fs.rmSync(temp,{recursive:true,force:true});signal?.throwIfAborted()
    if(e.message.includes('espacio')||e.code==='ENOENT')throw e
    reason=engine+' no pudo convertir el archivo.'
    update({title,engine,phase:'Reintentando',percent:0,warning:reason})
   }
  }
  if(used)break
 }
 signal?.throwIfAborted()
 if(!used)throw Error(reason||'Error de codificación.')
 try{
  let master='#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-INDEPENDENT-SEGMENTS\n',seconds=0
  for(const {width,height,rate} of levels){
   const name='v'+height+'.m3u8',list=fs.readFileSync(path.join(temp,name),'utf8')
   const parts=[...list.matchAll(/#EXTINF:([\d.]+),/g)]
   if(!parts.length||!list.includes('#EXT-X-ENDLIST'))throw Error('Faltan segmentos del video.')
   seconds=Math.max(seconds,parts.reduce((a,x)=>a+Number(x[1]),0))
   master+='#EXT-X-STREAM-INF:BANDWIDTH='+Math.ceil(rate*1300+160000)+',RESOLUTION='+width+'x'+height+'\n'+name+'\n'
  }
  await run('ffmpeg',[...common,'-ss',String(Math.min(duration*.1,20)),...input,'-map','0:V:0','-frames:v','1','-vf','scale=640:-2','-q:v','4',path.join(temp,'cover.jpg')],signal)
  const info={title,duration:seconds,profiles:levels.map(l=>l.height)}
  fs.writeFileSync(path.join(temp,'master.m3u8'),master)
  fs.writeFileSync(path.join(temp,'info.json'),JSON.stringify(info))
  signal?.throwIfAborted()
  fs.renameSync(temp,path.join(catalog,id))
  update({title,engine:used,phase:'Disponible',percent:100,speed})
  return {id,...info}
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
}
module.exports={prepare,detect}
if(require.main===module){
 const [mode,file,quality='quick']=process.argv.slice(2)
 if(!file){console.error('Arrastra un video al archivo CMD.');process.exitCode=1}
 else prepare({mode,file:path.resolve(file),quality,update:x=>console.log(x.phase,x.engine,x.percent+'%',x.speed||'')}).catch(e=>{console.error(e.message);process.exitCode=1})
}
