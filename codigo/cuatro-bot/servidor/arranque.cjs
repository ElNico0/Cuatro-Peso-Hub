'use strict'
// Load the Hub's Cinema adapter in this child only. The private entry point,
// its dependencies, storage and login stay in the original working directory.
const path=require('node:path')
const base=process.cwd()
const local=path.join(base,'cine')
const adapter=require('./archivos/servidor.cjs')
const service=require.resolve(path.join(local,'servidor.cjs'))
const Module=require('node:module')
const bridge=new Module(service)
bridge.filename=service
const panel=require('./controles.cjs').create(m=>{if(process.connected)process.send(m)},JSON.parse(process.env.CP_PREFS||'{}'))
let installed=false
function install(client){
 if(installed||!client?.on)return
 installed=true
 panel.bind(client)
 return adapter.instalar(client,{local,group:true,watch:panel.watch})
}
bridge.exports={...adapter,instalar:install}
bridge.loaded=true
require.cache[service]=bridge
process.on('message',panel.receive)
// Bind the original CommonJS module's own queue in memory without copying its login.
const filename=path.join(base,'index.js')
const entry=new Module(filename,module)
entry.filename=filename
entry.paths=Module._nodeModulePaths(base)
entry.__panel=panel
entry.__install=install
require.cache[filename]=entry
entry._compile(require('node:fs').readFileSync(filename,'utf8')+
 '\n;module.__install(typeof client==="undefined"?null:client);module.__panel.attach(typeof servers==="undefined"?null:servers,typeof control==="function"?control:null,typeof readInfo==="function"?readInfo:null)\n',filename)
entry.loaded=true
panel.tick()
setInterval(panel.tick,1000).unref()
