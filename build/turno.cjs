'use strict'
const assert=require('node:assert/strict')
const {reserve}=require('../codigo/cuatro-bot/servidor/turno.cjs')
const rows=new Map()
let serial=1000
const kit={token:'test-only',channel:'121212121212121212'}
const mock=async(url,req)=>{
 const id=url.split('/').at(-1)
 let data
 if(url.endsWith('/users/@me'))data={id:'bot'}
 else if(req.method==='GET')data=[...rows.values()]
 else if(req.method==='DELETE')rows.delete(id)
 else if(req.method==='POST'){
  const row={content:JSON.parse(req.body).content,id:String(++serial),author:{id:'bot'},timestamp:new Date().toISOString()}
  rows.set(row.id,row);data=row
 }
 return {ok:true,status:data?200:204,json:async()=>data,headers:{get:()=>new Date().toUTCString()}}
}
async function trial(){
 const start=()=>reserve(kit,assert.fail,mock,()=>new Promise(r=>setTimeout(r,10)))
 const results=await Promise.allSettled([start(),start(),start()])
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
 assert.equal(rows.size,1)
 await assert.rejects(start(),e=>e.safe.includes('otro PC'))
 await results.find(x=>x.status==='fulfilled').value()
 assert.equal(rows.size,0)
 await (await start())()
 assert.equal(rows.size,0)
 await assert.rejects(reserve(kit,assert.fail,async()=>({ok:false,status:403})))
 assert.equal(await reserve({token:'test',channel:''},assert.fail,assert.fail),null)
 console.log('Coordinación simulada de 3 equipos, parada, permisos y modo manual OK.')
}
trial().catch(e=>{console.error(e);process.exitCode=1})
