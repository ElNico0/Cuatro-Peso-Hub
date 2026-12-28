"use strict";

const path = require("node:path");
const fs = require("node:fs");
const {randomUUID} = require("node:crypto");
const {createInterface} = require("node:readline/promises");
const {home,profile,remote,stamp,uuid,run,executable,atomic,validate,pack,range}=require("./nube.cjs");
const {library}=require("./sala.cjs");
const root=path.resolve(__dirname,"..");
const local=path.join(__dirname,"catalogo");
const mb=n=>(n/1024/1024/1024).toFixed(2)+" GiB";
const temp=()=>fs.mkdtempSync(path.join(home,"trabajo-"));
function clean(dir) {
  if(path.dirname(dir)===home && /^trabajo-[a-zA-Z0-9]+$/.test(path.basename(dir)))
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
async function question(label){
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try{return (await prompt.question(label+" > ")).trim()} finally {prompt.close()}
}
async function confirm(label){return /^s[ií]?$/i.test(await question(label+" [S/N]"))}
async function about(conf=profile){
  const quota=JSON.parse(await run(["about","Cine:","--json"],{conf}));
  console.log("Cuenta de OneDrive · Capacidad",mb(quota.total),"· Libre",mb(quota.free));
  return quota;
}
async function connect() {
  console.log("Vas a autorizar a rclone en Microsoft. El acceso de lectura y escritura se aplica a tus archivos de OneDrive.");
  console.log("Cinema usa solo la carpeta Cuatro Peso Cinema. No compartas la configuración de rclone.");
  if(!await confirm("¿Conectar la cuenta en el navegador?"))return;
  const dir=temp();
  try {
    const conf=path.join(dir,"cuenta.conf");
    console.log("Abre tu cuenta de 1 TB en la ventana de Microsoft. Si no aparece, revisa tu navegador predeterminado.");
    await run(["config","create","Cine","onedrive","access_scopes","Files.ReadWrite offline_access",
        "config_is_local","true","--no-output"],{conf,timeout:420000});
    await about(conf);
    if(!await confirm("¿Usar esta cuenta y crear la carpeta Cuatro Peso Cinema?"))return;
    for (const sub of ["Videos","Indices"]) await run(["mkdir",remote+"/"+sub],{conf});
    if(fs.existsSync(stamp))fs.renameSync(stamp,path.join(home,"catalogo-previo-"+randomUUID()+".json"));
    fs.renameSync(conf,profile);
    console.log("Cuenta conectada.");
  } finally {clean(dir)}
  await sync();
}
async function sync(){
  const dir=temp();
  try {
    console.log("Consultando los títulos guardados en OneDrive...");
    const data=JSON.parse(await run(["lsjson",remote+"/Videos","--files-only","--no-modtime","--no-mimetype"],{limit:16*1024*1024}));
    const videos=new Map(data.map(o=>[o.Name,o.Size]));
    await run(["copy",remote+"/Indices",dir,"--include","/*.json","--max-size","8M","--max-depth","1"],{timeout:900000});
    const entries=[];
    for (const f of fs.readdirSync(dir)){
      if(!uuid.test(f.slice(0,-5)) || !f.endsWith(".json")) continue;
      const item=validate(JSON.parse(fs.readFileSync(path.join(dir,f),"utf8")));
      if(f!==item.id+".json" || videos.get(item.id+".tar")!==item.bytes){
        console.warn("Se omitió una copia incompleta:",item.id);continue;
      }
      entries.push(item);
    }
    atomic(stamp,entries);
    console.log("Películas comprobadas en OneDrive:",entries.length);
    for(const entry of entries) console.log(" ·",entry.title,mb(entry.bytes));
    return entries;
  }finally{clean(dir)}
}
async function upload(id, source=local) {
  if(!uuid.test(id))throw Error("Selección no válida.");
  const folder=path.join(source,id);
  const amount=fs.readdirSync(folder).reduce((sum,n)=>sum+fs.lstatSync(path.join(folder,n)).size+1024,1024);
  const quota=await about();
  if(quota.free!=null&&quota.free<amount)throw Error("Falta espacio en OneDrive.");
  const disk=fs.statfsSync(home);
  if(disk.bavail*disk.bsize<amount+64*1024*1024)throw Error("Falta espacio temporal en el disco local.");
  const dir=temp();
  try {
    const staged=path.join(dir,"Videos");
    fs.mkdirSync(staged);
    const dest=path.join(staged,id+".tar");
    console.log("Empaquetando el video preparado sin recodificar...",mb(amount));
    const index=await pack(folder,id,dest);
    const meta=path.join(dir,id+".json");atomic(meta,index);
    console.log("Subiendo",index.title,mb(index.bytes));
    await run(["copyto",dest,remote+"/Videos/"+id+".tar","--immutable","--checksum",
      "--stats","5s","--stats-one-line","--stats-log-level","NOTICE"],{timeout:86400000,progress:true});
    await run(["check",staged,remote+"/Videos","--one-way","--include","/"+id+".tar"],{timeout:3600000});
    // Prueba una lectura parcial real antes de publicar el índice.
    const test=Math.min(4096,index.bytes), offset=index.bytes-test;
    const remoteTail=await range(id,offset,test);
    const buf=Buffer.alloc(test),fd=fs.openSync(dest,"r");
    try {fs.readSync(fd,buf,0,test,offset)} finally {fs.closeSync(fd)}
    if(!remoteTail.equals(buf))throw Error("No pude comprobar la lectura parcial de OneDrive.");
    await run(["copyto",meta,remote+"/Indices/"+id+".json","--immutable","--checksum"]);
    const saved=await run(["cat",remote+"/Indices/"+id+".json"],{limit:8388608});
    if(!saved.equals(fs.readFileSync(meta))) throw Error("El índice no coincide. Conserva el original.");
    const old=fs.existsSync(stamp)?JSON.parse(fs.readFileSync(stamp,"utf8")):[];
    atomic(stamp,[...old.filter(o=>o.id!==id),index]);
    console.log("Guardada en OneDrive ·",index.title,"· ID",id);
  }finally{clean(dir)}
}

async function existing(){
  const options=[...library(local).values()];
  if(!options.length)return console.log("No hay películas locales preparadas.");
  const cloud=await sync();
  options.forEach((item,i)=>console.log(i+1,item.title,cloud.some(m=>m.id===item.id)?"(ya guardada)":""));
  const index=Number(await question("Número de película para subir, 0 para cancelar"));
  if(!Number.isInteger(index)||!options[index-1])return;
  const item=options[index-1];
  if(cloud.some(m=>m.id===item.id))return console.log("Esta película ya está guardada en OneDrive.");
  if(await confirm("¿Subir «"+item.title+"» y conservar tu copia local?"))await upload(item.id);
}
function selectFiles() {
  const script = [
    "$ErrorActionPreference='Stop'",
    "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)",
    "Add-Type -AssemblyName System.Windows.Forms",
    "$d=New-Object System.Windows.Forms.OpenFileDialog",
    "$d.Title='Cuatro Peso Cinema - Selecciona tus videos'",
    "$d.Filter='Video|*.mkv;*.mp4;*.m4v;*.mov;*.avi;*.webm;*.ts;*.m2ts;*.flv;*.mpg;*.mpeg|Todos|*.*'",
    "$d.Multiselect=$true",
    "if ($d.ShowDialog() -eq 'OK') { $d.FileNames }",
    "$d.Dispose()"
  ].join(";");
  const shell = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const result = spawnSync(shell, ["-NoProfile", "-NonInteractive", "-STA", "-Command", script],
    {encoding: "utf8"});
  if (result.status !== 0) throw Error("Arrastra tu video directamente al archivo .cmd.");
  return result.stdout.split(/\r?\n/).filter(Boolean);
}

async function prepareNew(files) {
  const motor=require(path.join(root,"motor","preparar.cjs"));
  if(!files.length)files.push(...selectFiles());
  if(!files.length)return;
  const mode=await question("1 Rápido · 2 AMD · 3 Varias calidades · 0 Cancelar");
  if(!["1","2","3"].includes(mode))return;
  await about();
  for (const file of files)console.log(" ·",path.basename(file));
  if(!await confirm("¿Preparar y subir estas películas a OneDrive? Se conservarán los videos originales."))return;
  const ac=new AbortController();
  process.once("SIGINT",()=>ac.abort());
  for(const input of files) {
    const working=temp();
    let movie;
    try {
      movie=await motor.prepare({...motor.locate(),catalog:working},input,["","auto","amd","multi"][+mode],ac.signal);
      await upload(movie.id,working);
    }catch(e){
      if(movie){
        fs.mkdirSync(local,{recursive:true});
        const from=path.join(working,movie.id);
        try{fs.renameSync(from,path.join(local,movie.id));console.warn("Se conservó la preparación en el catálogo local.")}
        catch{console.warn("Se conservó la preparación en",from)}
      }
      throw e;
    }finally{
      if(!movie||!fs.existsSync(path.join(working,movie.id)))clean(working);
    }
    if(ac.signal.aborted)break;
  }
}

async function main(){
  fs.mkdirSync(home,{recursive:true});
  const [mode,...files]=process.argv.slice(2);
  if(mode==="check"){executable();return}
  executable();
  const lock=path.join(home,"gestion.lock");
  try {fs.writeFileSync(lock,String(process.pid),{flag:"wx"})}
  catch {throw Error("Ya hay otra operación. Si se interrumpió, cierra los gestores y quita solo gestion.lock en "+home)}
  try{
    if(mode==="connect")return await connect();
    if(!fs.existsSync(profile))throw Error("Primero abre CONECTAR-ONEDRIVE.cmd.");
    if(mode==="sync")return await sync();
    if(mode==="upload")return await existing();
    if(mode==="new")return await prepareNew(files);
  }finally{if(fs.existsSync(lock))fs.unlinkSync(lock)}
}
if(require.main===module)main().catch(e=>{
  console.error(e instanceof SyntaxError?"El catálogo o la configuración no son válidos.":e.message);
  process.exitCode=1;
});
module.exports={sync,upload};

