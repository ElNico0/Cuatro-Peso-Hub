'use strict'
// Optional coordination between portable copies on a dedicated Discord text channel.
// Never put credentials, account names, addresses or machine names in the marker.
const {setTimeout:delay}=require('node:timers/promises')
const marker='Cuatro Peso Hub · Sesión portátil'
const safe=text=>Object.assign(Error('coordination'),{safe:text})
async function reserve({token,channel},onLoss,request=fetch,wait=delay){
 if(!channel)return null
 if(!/^\d{16,22}$/.test(channel))throw safe('El canal de coordinación no es válido.')
 async function call(endpoint,method='GET',content){
  const response=await request('https://discord.com/api/v10'+endpoint,{method,redirect:'error',signal:AbortSignal.timeout(8000),
   headers:{Authorization:'Bot '+token,'Content-Type':'application/json'},
   body:content?JSON.stringify({content,allowed_mentions:{parse:[]}}):undefined})
  if(!response.ok)throw safe(response.status===401?'Discord rechazó el token. Verifica el token del bot.':'No se pudo comprobar el turno en Discord. Revisa el canal, el historial y los permisos del bot.')
  return {data:response.status===204?null:await response.json(),now:Date.parse(response.headers.get('date'))}
 }
 const me=(await call('/users/@me')).data.id
 const base='/channels/'+channel+'/messages'
 async function active(){
  const {data,now}=await call(base+'?limit=100')
  if(!Array.isArray(data)||!Number.isFinite(now)||data.length>=100)throw safe('Usa un canal privado exclusivo para el turno de Cuatro Peso.')
  return data.filter(m=>m.author?.id===me&&m.content?.startsWith(marker)&&now-Date.parse(m.edited_timestamp||m.timestamp)<100000)
   .sort((a,b)=>BigInt(a.id)<BigInt(b.id)?-1:1)
 }
 const occupied=()=>safe('El bot ya está en línea en otro PC. Si se interrumpió la sesión, espera hasta 100 segundos.')
 if((await active()).length)throw occupied()
 const r=await call(base,'POST',marker+' · Iniciando')
 const id=r.data.id,endpoint=base+'/'+id
 let closed=false,timer,deadline
 async function release(){
  if(closed)return
  closed=true;clearInterval(timer);clearTimeout(deadline)
  try{await call(endpoint,'DELETE')}catch{}
 }
 const verify=async()=>{
  const list=await active()
  if(!list.some(m=>m.id===id))throw safe('No se pudo comprobar la reserva. Revisa el permiso Leer historial de mensajes.')
  if(list[0].id!==id)throw occupied()
 }
 function lost(){
  if(closed)return
  onLoss()
  release()
 }
 function guard(){
  clearTimeout(deadline)
  deadline=setTimeout(lost,73000);deadline.unref()
 }
 try{
  await wait(1200)
  await verify()
  guard()
  let checking=false
  timer=setInterval(async()=>{
   if(closed||checking)return
   checking=true
   try{
    await verify()
    if(closed)return
    await call(endpoint,'PATCH',marker+' · En línea · <t:'+Math.floor(Date.now()/1000)+':T>')
    if(!closed)guard()
   }catch(e){if(e.safe&&/otro PC|reserva/.test(e.safe))lost()}
   finally{checking=false}
  },25000)
  timer.unref()
  return release
 }catch(e){await release();throw e}
}
module.exports={reserve}
