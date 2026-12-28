"use strict"
const {create}=require('../codigo/cuatro-bot/servidor/gestion.cjs')
const {createCinema}=require('../codigo/cuatro-bot/servidor/archivos/servidor.cjs')
const {once}=require('node:events')
const {mkdtempSync,writeFileSync,mkdirSync,rmSync}=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const root=mkdtempSync(path.join(require('node:os').tmpdir(),'prueba-bot-'))
const delay=ms=>new Promise(r=>setTimeout(r,ms))
async function trial(){
 mkdirSync(path.join(root,'cine/web'),{recursive:true})
 for(const [name,body] of Object.entries({
 'cine/web/vendor.js':'/* local */','cine/servidor.cjs':'throw Error("wrong server")',
 'cine/config.local.json':'{"hosts":["123456789012345678"]}',
 'index.js':`const fs=require('node:fs')
const c=new (require('node:events').EventEmitter)()
require('./cine/servidor.cjs').instalar(c)
fs.appendFileSync('runs','x')
c.emit('clientReady')`}))writeFileSync(path.join(root,name),body)
 const manager=create(root,{group:true,origin:'https://local.test'})
 manager.server.listen(0,'127.0.0.1')
 await once(manager.server,'listening')
 const url='http://127.0.0.1:'+manager.server.address().port
 const act=async op=>fetch(url+'/cp/'+op,{method:'POST',headers:{'X-Cuatro-Peso':'13'}})
 try{
  assert.equal((await fetch(url+'/cp/start',{method:'POST'})).status,403)
  assert.equal((await act('status')).status,200)
  const res=await Promise.all(['start','start','cinema','cinema'].map(act))
  assert.ok(res.every(r=>r.status===200))
  for(let i=0;i<120&&manager.state.Cinema!=='online';i++)await delay(40)
  assert.equal(manager.state.Phase,'online')
  assert.equal(manager.state.Cinema,'online')
  assert.equal(require('node:fs').readFileSync(path.join(root,'runs'),'utf8'),'x')
  assert.equal((await fetch(url+'/')).status,200)
  assert.equal((await fetch(url+'/vendor.js')).status,200)
  assert.equal((await act('stop')).status,404)
  for(const action of ['player','config','prepare','restart','yt'])assert.equal((await act(action)).status,404)
  assert.equal((await (await act('start')).json()).Message,'El bot ya está en línea.')
  for(const action of ['hosts','drive'])assert.equal((await act(action)).status,404)
  const publicState=await (await act('status')).json()
  assert.ok(!publicState.Details&&!publicState.Admin)
  assert.equal(manager.snapshot().Admin,true)
  assert.equal((await fetch(url+'/index.js')).status,404)
  console.log('Una instancia para cuatro solicitudes, con ambos servicios activos')
 }finally{manager.close()}
 const author='222222222222222222',guildID='333333333333333333'
 const channel={id:'44',send:async card=>card}
 const guild={id:guildID,voiceStates:{cache:new Map([[author,{channelId:channel.id}]])}}
 const c=createCinema({guilds:{cache:new Map([[guildID,guild]])}},{url:'https://local.test',hosts:['111111111111111111']},{group:true})
 try{
  const msg={content:'!!cine',guild,channel,author:{id:author},member:{displayName:'Grupo',voice:{channel}},reply:async text=>text}
  await c.command(msg)
  assert.equal(c.rooms.size,1)
  assert.equal(c.rooms.get(channel.id).canControl(author),true)
  c.setURL('')
  assert.equal(c.rooms.size,0)
  console.log('Sala abierta por un miembro del canal sin rol de anfitrión')
 }finally{c.server.close()}
}
trial().finally(()=>rmSync(root,{recursive:true,force:true})).catch(e=>{console.error(e);process.exitCode=1})
