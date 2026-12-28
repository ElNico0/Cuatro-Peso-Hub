'use strict'
const os=require('node:os')
const modules={music:['p','queue','skip','pause','resume','stop','leave'],ai:['ia','buscar','img','edit'],riot:['lolrank'],cinema:['cine']}
function normalize(v={}){
 const names=Object.keys(modules),keys=Object.values(modules).flat()
 const flags=list=>Object.fromEntries(list.map(k=>[k,v[k]!==false]))
 return {prefix:typeof v.prefix==='string'&&/^[!#$%&*+?.~_-]{1,4}$/.test(v.prefix)?v.prefix:'!!',...flags([...names,...keys,'auto','alerts'])}
}
function create(send,initial){
 let readFirst,cfg=normalize(initial),client,app,servers,control,previous=process.cpuUsage(),last=performance.now()
 const ids=new WeakMap()
 let n=0
 const key=t=>{if(!t)return '';if(!ids.has(t))ids.set(t,String(++n));return ids.get(t)}
 const text=x=>String(x||'').slice(0,140)
 function allowed(k){
  const mod=Object.keys(modules).find(m=>modules[m].includes(k))
  return !mod||cfg[mod]&&cfg[k]
 }
 const requests=require('./listas.cjs').confirmations({warn:message=>send({event:'problem',message}),canPlay:()=>allowed('p')})
 function bind(c){
  client=c
  const original=c.emit
  c.emit=function(event,m,...rest){
   if(event==='messageCreate'&&typeof m?.content==='string'&&!m.author?.bot){
    const raw=m.content.trimStart()
    if(raw.startsWith(cfg.prefix)){
     const tail=raw.slice(cfg.prefix.length),word=tail.split(/\s+/)[0].toLowerCase()
     const k=word==='play'?'p':word
     if(!allowed(k))return false
     const urls=k==='p'&&m.guild&&!m.webhookId&&m.member?.voice?.channelId&&requests.parse(tail)
     if(urls){
      requests.ask(m,urls,url=>{
       m.content='!!p '+url
       original.call(this,event,m,...rest)
      },readFirst).catch(()=>send({event:'problem',message:'No se pudo enviar la pregunta de la lista. Revisa los permisos de mensajes.'}))
      return true
     }
     m.content='!!'+tail
    }else if(raw.startsWith('!!'))return false
   }
   if(event==='interactionCreate'&&m?.customId){
    if(requests.button(m))return true
    const [type,,act]=m.customId.split(':')
    if((type==='cine'&&!allowed('cine'))||(type==='cp'&&(!cfg.music||!allowed(act)))){
     Promise.resolve(m.reply({content:'Este control está desactivado en el Hub.',flags:64})).catch(()=>{})
     return false
    }
   }
   return original.call(this,event,m,...rest)
  }
 }
 function tick(){
  const now=performance.now(),us=process.cpuUsage(),delta=us.user+us.system-previous.user-previous.system
  const cpu=100*delta/(1000*Math.max(1,now-last)*(os.availableParallelism?.()||os.cpus().length||1))
  last=now;previous=us
  const stats={cpu:Math.min(100,cpu).toFixed(1),ram:Math.round(process.memoryUsage().rss/1048576),seconds:Math.floor(process.uptime()),supported:!!servers&&!!control,players:[],rooms:[]}
  for(const [guild,s] of servers||[]){
   if(!s.current&&!s.queue?.length)continue
   const t=s.current
   stats.players.push({guild,name:text(client?.guilds?.cache?.get(guild)?.name||guild),key:key(t),title:text(t?.title||'Preparando audio…'),artist:text(t?.artist),duration:text(t?.duration),elapsed:Math.floor((t?.resource?.playbackDuration||0)/1000),status:s.player?.state?.status,count:s.queue.length,queue:s.queue.slice(0,100).map(q=>({key:key(q),title:text(q.title||'Pista pendiente'),duration:text(q.duration)}))})
   if(stats.players.length>=12)break
  }
  for(const room of app?.rooms.values()||[]){
   stats.rooms.push({name:text(room.name),title:text(room.current?.title),position:room.position(),playing:room.started!==null,count:room.viewers.size,queued:room.queue.length})
   if(stats.rooms.length>=50)break
  }
  stats.guilds=[]
  if(app?.hostView&&client?.guilds?.cache){
   for(const [id,guild] of client.guilds.cache){
    stats.guilds.push({id,name:text(guild.name||id),...app.hostView(id)})
    if(stats.guilds.length>=100)break
   }
  }
  send({event:'stats',stats})
 }
 function receive(m){
  if(m?.event==='refresh'){app?.refresh(true);return}
  if(m?.event==='cfg'){cfg=normalize(m.cfg);return}
  if(m?.event==='hosts'){
   if(!app?.editHost)return send({event:'problem',message:'Espera a que el bot esté conectado.'})
   app.editHost(m).then(message=>{send({event:'hostResult',message});tick()})
    .catch(e=>send({event:'problem',message:e.safe||'No se pudo modificar el anfitrión. Revisa el servidor, el ID y los permisos.'}))
   return
  }
  if(m?.event!=='player')return
  const error=message=>send({event:'problem',message})
  const s=servers?.get(m.guild)
  if(!s||!control||m.current!==key(s.current))return error('Cambió la pista. Vuelve a intentarlo.')
  const i=s.queue.findIndex(q=>key(q)===m.key)
  if(m.action==='clear')s.queue.length=0
  else if(['up','remove'].includes(m.action)){
   if(i<0)return error('La cola ya cambió.')
   if(m.action==='remove')s.queue.splice(i,1)
   else if(i>0)[s.queue[i],s.queue[i-1]]=[s.queue[i-1],s.queue[i]]
  }else if(['pause','resume','skip','stop'].includes(m.action)){
   const msg=control(s,m.action)
   if(msg)return error(text(msg))
  }else return
  send({event:'controlled',action:m.action})
  tick()
 }
 return {bind,watch:a=>{app=a},attach:(s,f,first)=>{readFirst=first;if(s instanceof Map)servers=s;control=f},receive,tick}
}
module.exports={create,normalize}
