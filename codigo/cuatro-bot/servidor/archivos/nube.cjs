"use strict";

// Cinema usa un perfil independiente de rclone. Las rutas remotas solo contienen UUID de Cinema.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {spawn} = require("node:child_process");
const {randomUUID} = require("node:crypto");
const home = path.join(process.env.LOCALAPPDATA || os.homedir(), "CuatroPesoCinema");
const profile = path.join(home, "onedrive.conf");
const remote = "Cine:Cuatro Peso Cinema";
const stamp = path.join(home, "catalogo.json");
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const allowed = /^(?:info\.json|cover\.jpg|master\.m3u8|v\d{2,4}(?:\.m3u8|_\d{6,8}\.ts))$/;
const BLOCK = 12 * 1024 * 1024;

function executable() {
  const roots = [path.join(process.cwd(),"cine"),__dirname, path.join(process.env.LOCALAPPDATA || home,"Microsoft","WinGet","Links"),
    ...(process.env.PATH || "").split(path.delimiter).map(s => s.replace(/^"|"$/g,""))];
  for (const root of roots) {
    if (!path.isAbsolute(root)) continue;
    const file = path.join(root, "rclone.exe");
    if (fs.existsSync(file)) return file;
  }
  throw Error("Falta rclone. Abre CONECTAR-ONEDRIVE.cmd para instalarlo.");
}

function run(args, {conf=profile, limit=1024*1024, progress=false, timeout=90000}={}) {
  return new Promise((resolve,reject) => {
    const c = spawn(executable(), [...args,"--config",conf,"--retries","3","--low-level-retries","5",
      "--contimeout","15s","--timeout","1m"], {stdio:["ignore","pipe","pipe"],windowsHide:true});
    const blocks=[];
    let bytes=0, error="", aborted=false;
    const timer=setTimeout(()=>{aborted=true;c.kill()},timeout);
    c.on("error",e=>{clearTimeout(timer);reject(Error("No pude ejecutar rclone: "+e.code))});
    c.stdout.on("data",b=>{
      bytes+=b.length;
      if(bytes>limit){aborted=true;c.kill()}else blocks.push(b);
    });
    c.stderr.on("data",d=>{
      error=(error+d.toString()).slice(-4096);
      if (progress) {
        for (const line of d.toString().split(/\r?\n/)) {
          const stats=line.match(/(\d+%)\s*,\s*([\d.]+ [A-Za-z/]+),\s*ETA ([\dhms.]+)/);
          if(stats) console.log("Subida "+stats[1]+" · "+stats[2]+" · Restan "+stats[3]);
        }
      }
    });
    c.on("close",code=>{
      clearTimeout(timer);
      if (!code && !aborted) return resolve(Buffer.concat(blocks));
      const hint = /quota|insufficientStorage/i.test(error) ? "Comprueba el espacio disponible." :
        /invalid_grant|token expired|authentication|unauthorized/i.test(error) ? "Vuelve a conectar tu cuenta." :
        /403|accessDenied|forbidden/.test(error) ? "Revisa los permisos de tu cuenta de Microsoft." :
        "Revisa Internet y la conexión de OneDrive.";
      reject(Error("No se completó la operación de rclone ("+code+"). "+hint));
    });
  });
}
function atomic(file, value) {
  const tmp=file+"."+randomUUID()+".tmp";
  fs.writeFileSync(tmp,JSON.stringify(value),{flag:"wx",mode:0o600});
  try {fs.renameSync(tmp,file)} finally {if(fs.existsSync(tmp))fs.unlinkSync(tmp)}
}

function validate(index) {
  const {id,title,duration,profiles,bytes,parts} = index;
  if(index.version!==1 || !uuid.test(id) || typeof title!=="string" || !title.length || title.length>128 ||
    !(duration>0 && Number.isFinite(duration)) || !Array.isArray(profiles) || !profiles.length ||
    !profiles.every(h=>Number.isInteger(h)&&h>=10&&h<=2160) ||
    !Number.isSafeInteger(bytes) || bytes<=0 || !parts?.["master.m3u8"] ||
    !profiles.every(h=>parts["v"+h+".m3u8"])) throw Error("Índice de película no válido.");
  for(const [name,loc] of Object.entries(parts)) {
    if(!allowed.test(name)||!Array.isArray(loc)||loc.length!==2||!loc.every(Number.isSafeInteger)
      ||loc[0]<0||loc[1]<1||loc[0]+loc[1]>bytes||loc[1]>128*1024*1024) throw Error("Fragmento no válido.");
  }
  return index;
}

// Archivo TAR estándar sin compresión. Cada entrada conserva sus bytes HLS originales.
function header(name,size) {
  const b=Buffer.alloc(512);
  b.write(name,0,100,"ascii");
  function octal(value,pos,width){b.write(value.toString(8).padStart(width-1,"0")+"\0",pos,width,"ascii")}
  octal(420,100,8);octal(0,108,8);octal(0,116,8);octal(size,124,12);octal(0,136,12);
  b.fill(32,148,156);b[156]=48;b.write("ustar\0",257,6,"ascii");b.write("00",263,2,"ascii");
  octal(b.reduce((sum,v)=>sum+v,0),148,7);
  return b;
}
async function pack(folder,id,dest) {
  if(!uuid.test(id) || !(await fs.promises.lstat(folder)).isDirectory())throw Error("Carpeta incorrecta.");
  const names=(await fs.promises.readdir(folder)).filter(n=>allowed.test(n));
  names.sort((a,b)=>Number(a.endsWith(".ts"))-Number(b.endsWith(".ts"))||a.localeCompare(b));
  const parts={};
  const out=await fs.promises.open(dest,"wx");
  let bytes=0, info;
  async function put(buf) {
    let sent=0;
    while(sent<buf.length) {
      const {bytesWritten}=await out.write(buf,sent,buf.length-sent);
      if(!bytesWritten) throw Error("No se pudo escribir el archivo temporal.");
      sent+=bytesWritten;bytes+=bytesWritten;
    }
  }
  try {
    const files=new Set(names);
    for(const name of names) {
      const file=path.join(folder,name);
      const st=await fs.promises.lstat(file);
      if(!st.isFile()||st.size<1||st.size>128*1024*1024)throw Error("Archivo no válido en la película.");
      if(name==="info.json")info=JSON.parse(await fs.promises.readFile(file,"utf8"));
      if(name.endsWith(".m3u8")) {
        const list=await fs.promises.readFile(file,"utf8");
        if(!list.startsWith("#EXTM3U")||/URI\s*=/i.test(list)||
          list.split(/\r?\n/).some(s=>s&&!s.startsWith("#")&&!files.has(s))) {
          throw Error("Faltan fragmentos o hay enlaces externos en la película.");
        }
      }
      await put(header(name,st.size));
      parts[name]=[bytes,st.size];
      for await(const chunk of fs.createReadStream(file,{highWaterMark:1024*1024}))await put(chunk);
      if(bytes-parts[name][0]!==st.size)throw Error("La película cambió durante el empaquetado.");
      await put(Buffer.alloc((512-st.size%512)%512));
    }
    await put(Buffer.alloc(1024));
  } finally {await out.close()}
  if(!info || !names.some(n=>n.endsWith(".ts"))) throw Error("Película incompleta.");
  return validate({version:1,id,title:info.title,duration:info.duration,profiles:info.profiles,bytes,parts});
}

async function range(id,start,size) {
  if(!uuid.test(id))throw Error("ID no válido");
  return run(["cat",remote+"/Videos/"+id+".tar","--offset",String(start),"--count",String(size)],
    {limit:size,timeout:60000});
}

function cloud({file=stamp,load=range,block=BLOCK,maxBlocks=10}={}) {
  let indices=new Map(), last="", active=0;
  const cache=new Map(), pending=new Map(), queue=[];
  function scan() {
    try {
      const stat=fs.statSync(file);
      const marker=stat.mtimeMs+"-"+stat.size+"-"+stat.ino;
      if(last===marker)return;
      const data=JSON.parse(fs.readFileSync(file,"utf8"));
      const next=new Map();
      for(const movie of data) next.set(validate(movie).id,movie);
      indices=next;last=marker;cache.clear();
    } catch(e){
      if(e.code==="ENOENT"){indices.clear();last="";cache.clear()}
      else console.warn("[Cinema] No se pudo actualizar el índice de OneDrive.");
    }
  }
  function merge(local) {
    scan();
    for(const [id,item] of indices){
      const {title,duration,profiles}=item;
      if(local.has(id))local.get(id).storage="Local + OneDrive";
      else local.set(id,{id,title,duration,profiles,storage:"OneDrive"});
    }
    return local;
  }
  function pump() {
    while(active<3&&queue.length){
      const task=queue.shift();active++;
      task().finally(()=>{active--;pump()});
    }
  }
  function get(item,n) {
    const k=item.id+":"+n;
    if(cache.has(k)){
      const value=cache.get(k);cache.delete(k);cache.set(k,value);
      return Promise.resolve(value);
    }
    if(pending.has(k))return pending.get(k);
    if(queue.length>40)return Promise.reject(Error("Servidor ocupado"));
    const promise=new Promise((resolve,reject)=>{
      queue.push(async()=>{
        try {
          const offset=n<0?0:n*block;
          const size=Math.min(n<0?256*1024:block,item.bytes-offset);
          const data=await load(item.id,offset,size);
          if(data.length!==size)throw Error("Descarga parcial incompleta.");
          if(indices.get(item.id)===item){
            cache.set(k,data);
            while(cache.size>maxBlocks)cache.delete(cache.keys().next().value);
          }
          resolve(data);
        }catch(e){reject(e)}
        finally {pending.delete(k)}
      });
    });
    pending.set(k,promise);pump();return promise;
  }
  function part(id,name) {
    const movie=indices.get(id);
    if(!movie||!allowed.test(name)||!Object.hasOwn(movie.parts,name))return null;
    const [offset,length]=movie.parts[name];
    return {length,async bytes() {
      if(!name.endsWith(".ts") && offset+length<=256*1024 && !cache.has(movie.id+":0")){
        const head=await get(movie,-1);
        return head.subarray(offset,offset+length);
      }
      const chunks=[];
      let cur=offset;
      while(cur<offset+length){
        const n=Math.floor(cur/block), chunk=await get(movie,n);
        const from=cur%block,take=Math.min(chunk.length-from,offset+length-cur);
        if(take<=0)throw Error("Fragmento incompleto.");
        chunks.push(chunk.subarray(from,from+take));cur+=take;
      }
      return chunks.length===1?chunks[0]:Buffer.concat(chunks,length);
    }};
  }
  return {merge,part};
}
module.exports={home,profile,remote,stamp,uuid,run,executable,atomic,validate,pack,cloud,range};

