'use strict'
// Confirmation runs before the existing Discord music handler sees the request.
const {randomUUID}=require('node:crypto')
const validId=id=>/^[\w-]{11}$/.test(id||'')
function parse(tail){
 const raw=tail.trim().split(/\s+/)[1]
 if(!raw)return
 let u
 try{u=new URL(raw.replace(/^<|>$/g,''))}catch{return}
 if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.port||!u.searchParams.get('list'))return
 if(!/^(?:(?:www\.|m\.|music\.)?youtube\.com|(?:www\.)?youtu\.be)$/i.test(u.hostname))return
 const id=u.hostname.endsWith('youtu.be')?u.pathname.split('/')[1]:u.searchParams.get('v')||u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})/)?.[1]
 return {all:u.href,single:validId(id)?'https://www.youtube.com/watch?v='+id:null}
}
const silent={parse:[],repliedUser:false}
const body=content=>({content,components:[],allowedMentions:silent})
function confirmations({warn,canPlay,timeout=60000}){
 const pending=new Map(),active=new Map()
 function button(i){
  if(!i.customId?.startsWith('cpl:'))return false
  const [,id,choice]=i.customId.split(':')
  const req=pending.get(id)
  if(!req||!['all','one'].includes(choice)||i.user?.id!==req.user||i.guildId!==req.guild||i.channelId!==req.channel){
   i.reply({...body(req?'Solo quien pidió la canción puede elegir.':'Esta pregunta ya venció.'),flags:64}).catch(()=>{})
   return true
  }
  pending.delete(id)
  clearTimeout(req.timer)
  req.answer(i,choice).catch(()=>warn('No se pudo confirmar la selección. Vuelve a enviar el enlace.')).finally(()=>active.delete(req.key))
  return true
 }
 async function ask(m,urls,forward,first){
  const user=m.author.id,guild=m.guild.id,channel=m.channelId,voice=m.member?.voice?.channelId
  const key=guild+':'+user
  if(active.has(key))return m.reply(body('Responde primero a tu pregunta de lista pendiente.'))
  const id=randomUUID()
  active.set(key,id)
  try{
   const prompt=await m.reply({content:'**¿Deseas agregar la lista de canciones?**\n'+(urls.single?'Puedes reproducir solo la canción del enlace.':'Puedes reproducir solo la primera pista.')+' Tienes 60 segundos para elegir.',allowedMentions:silent,
    components:[{type:1,components:[
     {type:2,custom_id:'cpl:'+id+':one',label:urls.single?'No, solo esta canción':'No, solo la primera',style:1},
     {type:2,custom_id:'cpl:'+id+':all',label:'Sí, toda la lista',style:2}
    ]}]})
   const timer=setTimeout(()=>{
    pending.delete(id);active.delete(key)
    prompt.edit(body('Tiempo agotado. No se añadió nada a la cola.')).catch(()=>{})
   },timeout)
   timer.unref?.()
   const answer=async(i,choice)=>{
    const valid=()=>canPlay()&&voice&&m.member?.voice?.channelId===voice&&(!i.member?.voice||i.member.voice.channelId===voice)
    if(!valid())return i.update(body('El canal de voz o la configuración cambió. Envía otra vez el comando.'))
    await i.update(body(choice==='all'?'Preparando la lista completa…':'Preparando una sola canción…'))
    let url=choice==='all'?urls.all:urls.single
    if(!url&&first){
     try{
      const result=await first(urls.all)
      const item=result?.entries?.find(x=>validId(x?.id))||result
      if(validId(item?.id))url='https://www.youtube.com/watch?v='+item.id
     }catch{}
    }
    if(!url||!valid())return prompt.edit(body('No se pudo seleccionar la primera canción. Envía el enlace de un video.'))
    forward(url)
   }
   pending.set(id,{key,user,guild,channel,timer,answer})
  }catch(e){active.delete(key);throw e}
 }
 return {parse,ask,button}
}
module.exports={parse,confirmations}
