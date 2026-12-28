'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs'),os=require('node:os'),path=require('node:path')
const {EventEmitter}=require('node:events')
const {setTimeout:wait}=require('node:timers/promises')
const {create}=require('../codigo/cuatro-bot/servidor/controles.cjs')
const {confirmations}=require('../codigo/cuatro-bot/servidor/listas.cjs')
const {createCinema}=require('../codigo/cuatro-bot/servidor/archivos/servidor.cjs')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cp120-'))
const me='111111111111111111',friend='222222222222222222',guild='333333333333333333',channel='444444444444444444'
async function test(){
 const c=new EventEmitter(),received=[],answers=[],warn=[]
 const controls=create(m=>warn.push(m),{prefix:'!!'})
 controls.bind(c)
 controls.attach(null,null,async()=>({entries:[{id:'testID00001'}]}))
 c.on('messageCreate',m=>received.push(m.content))
 const reply=async x=>{answers.push(x);return {edit:reply}}
 const message=url=>({content:'!!p '+url,author:{id:me},member:{voice:{channelId:channel}},guild:{id:guild},channelId:channel,reply})
 const base='https://www.youtube.com/watch?v=testID00000',url=base+'&list=RDtestID00000&start_radio=1'
 async function ask(url){
  c.emit('messageCreate',message(url))
  await wait(1)
  const opts=answers.at(-1).components[0].components
  return (i,user=me)=>c.emit('interactionCreate',{customId:opts[i].custom_id,user:{id:user},guildId:guild,channelId:channel,reply,update:reply})
 }
 const click=await ask(url)
 click(1,friend);await wait(1)
 assert.equal(received.length,0)
 click(0);click(1);await wait(1)
 assert.deepEqual(received,['!!p '+base])
 const all=await ask(url);all(1);await wait(1)
 assert.equal(received[1],'!!p '+url)
 const pure=await ask('https://youtube.com/playlist?list=sample');pure(0);await wait(1)
 assert.equal(received[2],'!!p https://www.youtube.com/watch?v=testID00001')
 c.emit('messageCreate',message(base));assert.equal(received[3],'!!p '+base)
 const short=confirmations({warn:assert.fail,canPlay:()=>true,timeout:10})
 await short.ask(message(url),short.parse('p '+url),assert.fail)
 await wait(35);assert.match(answers.at(-1).content,/Tiempo agotado/)
 assert.equal(warn.length,0)
 console.log('Listas · autor, doble clic, canción, lista, primera pista, enlace simple y vencimiento OK')
 const server={id:guild,members:{fetch:async({user})=>({id:user,user:{bot:user===channel}})},voiceStates:{cache:new Map([[friend,{channelId:channel}]])}}
 const client={guilds:{cache:new Map([[guild,server]])}}
 const make=()=>createCinema(client,{hosts:[me],url:'https://grupo.example'},{group:true,hostsFile:path.join(dir,'hosts.json')})
 let app=make()
 await app.editHost({guild,user:friend,action:'add'})
 await app.editHost({guild,action:'restrict'})
 await assert.rejects(app.editHost({guild,user:channel,action:'add'}))
 await assert.rejects(app.editHost({guild,user:me,action:'remove'}))
 app.server.close()
 app=make()
 assert.ok(app.hostView(guild).restricted)
 assert.equal(app.hostView(guild).hosts.length,2)
 const msg={channel:{id:channel,send:async()=>{}},guild:server,content:'!!cine',author:{id:friend},member:{displayName:'Ejemplo',voice:{channel:{id:channel,send:async()=>{}}}},reply:async v=>v}
 await app.command(msg);assert.equal(app.rooms.size,1)
 await app.editHost({guild,user:friend,action:'remove'})
 assert.equal(app.rooms.size,0)
 assert.match(await app.command(msg),/anfitrión/)
 await app.editHost({guild,action:'open'})
 await app.command(msg);assert.equal(app.rooms.size,1)
 app.server.close()
 console.log('Anfitriones · persistencia, reserva, expulsión, cuenta fija y modo abierto OK')
}
test().finally(()=>fs.rmSync(dir,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1})
