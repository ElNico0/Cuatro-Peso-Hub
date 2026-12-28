"use strict";
const http = require("node:http");
const crypto = require("node:crypto");
const path = require("node:path");
const {fork,spawn} = require("node:child_process");
const root = path.resolve(__dirname, "..");
const secret = () => crypto.randomBytes(32).toString("hex");
const allowed = /^(?:\/|\/(?:app\.js|cine\.css|vendor\.js|logo\.webp|inter\.woff2)|\/media\/[a-z0-9_.\/-]+)$/i;

function panel(send, deps = {}) {
  const check = deps.check || (() => require("./iniciar.cjs").checkPort());
  const run = deps.run || (env => fork(path.join(root, "index.js"), [], {
    cwd:root, env:{...process.env,...env}, windowsHide:true, stdio:["ignore","pipe","pipe","ipc"]
  }));
  const connect = deps.connect || (addr => {
    const exe = require("./tunel.cjs").locate(process.env,root);
    if (!exe) throw Error("Instala cloudflared antes de abrir Cinema.");
    return spawn(exe, ["tunnel","--url",addr], {cwd:root,windowsHide:true,stdio:["ignore","pipe","pipe"]});
  });
  let child, tunnel, url="", invite="", expires=0, key="", expiry, timer, loginTimer;
  let active=false, cinema=false, opening=false, requested=false, ticket=false, generation=0, last=0;
  const info = s => send("INFO",s);
  const status = s => send("STATUS",s);
  const gateway = http.createServer((req,res) => {
    res.setHeader("Cache-Control","no-store");
    function reply(code){res.writeHead(code);res.end();}
    if (req.url === "/cp/iniciar" && req.method === "POST") {
      const got = req.headers.authorization || "";
      const expected = "Bearer "+invite;
      if (!invite || Date.now() >= expires || Buffer.byteLength(got) !== expected.length ||
          !crypto.timingSafeEqual(Buffer.from(got),Buffer.from(expected))) return reply(403);
      if (active) return reply(200);
      if (opening || child || requested) return reply(202);
      if (Date.now()-last < 15000) return reply(429);
      last=Date.now();
      start(true,true);
      return reply(202);
    }
    if (!cinema || !child || !url) return reply(503);
    const p=req.url.split("?")[0];
    if (!(["GET","HEAD"].includes(req.method) && allowed.test(p)) &&
        !(req.method==="POST" && ["/state","/login","/control"].includes(p))) return reply(404);
    if (Number(req.headers["content-length"])>4096) return reply(413);
    const proxy=http.request({
      host:"127.0.0.1",port:3817,path:req.url,method:req.method,agent:false,
      headers:{"content-type":req.headers["content-type"]||"","x-cp-internal":key}
    },r=>{
      if(res.destroyed) return r.destroy();
      res.writeHead(r.statusCode, r.headers);
      r.on("error",()=>res.destroy());
      r.pipe(res);
    });
    proxy.setTimeout(45000,()=>proxy.destroy());
    proxy.on("error",()=>res.headersSent?res.destroy():reply(502));
    res.on("close",()=>proxy.destroy());
    req.on("error",()=>proxy.destroy());
    req.pipe(proxy);
  });
  gateway.requestTimeout=15000;
  function revoke(){
    clearTimeout(expiry);
    ticket=false;invite="";expires=0;
    send("INVITE","");
  }
  function issue(){
    revoke();
    invite=secret();
    expires=Date.now()+12*3600000;
    expiry=setTimeout(()=>command("revoke"),12*3600000);
    send("INVITE",url+"#"+invite);
    info("Invitación válida por 12 horas. Compártela solo en privado.");
  }
  function closeTunnel(){
    clearTimeout(timer);
    revoke();
    url="";
    const old=tunnel;
    tunnel=null;
    if(old && old.exitCode==null) old.kill();
    send("URL","");
  }
  function down(){
    clearTimeout(loginTimer);
    active=false; cinema=false; key="";
    child=null;
    status("idle");
    if (!invite && !ticket) closeTunnel();
  }
  function stop(){
    generation++;
    opening=false;requested=false;
    closeTunnel();
    if (child) {
      status("stopping");
      child.kill();
    } else down();
    info("Inicio remoto desactivado. Túnel cerrado.");
  }
  function lost(){
    stop();
    info("No hay conexión con Cloudflare. Vuelve a iniciar o usa solo música.");
  }
  function ensure(){
    if (tunnel) return;
    send("URL","...");
    let proc;
    try {proc=connect("http://127.0.0.1:"+gateway.address().port);}
    catch { stop(); return info("Comprueba que cloudflared.exe esté instalado y disponible."); }
    tunnel=proc;
    let log="", address="", registered=false;
    timer=setTimeout(lost,60000);
    function read(data){
      if (proc!==tunnel || url) return;
      log=(log+data).slice(-8192);
      address=log.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|\|)/i)?.[0] || address;
      registered ||= /registered tunnel connection/i.test(log);
      if (!registered || !address) return;
      clearTimeout(timer);url=address;
      send("URL",url);
      if(ticket) issue();
      if(requested) start(true);
    }
    proc.stderr.on("data",read);
    proc.stdout.on("data",read);
    const fail=()=>{if(proc===tunnel)lost()};
    proc.on("error",fail);
    proc.on("exit",fail);
  }
  async function start(withCloud, remote=false){
    if (opening || child) return;
    if (withCloud && !url) {
      status("starting");requested=true;
      info("Conectando con Cloudflare…");
      return ensure();
    }
    if (!withCloud && tunnel) return info("Revoca la invitación antes de usar solo música.");
    opening=true;requested=false;
    const gen=++generation;
    status("starting");
    info(remote?"Inicio solicitado por un invitado.":"Conectando con Discord…");
    try {await check();}
    catch {
      if(gen===generation) {
        opening=false;down();
        info("Puerto 3817 ocupado. Cierra el bot anterior con Ctrl+C.");
      }
      return;
    }
    if(gen!==generation) return;
    opening=false;
    key=secret();
    try {child=run({CP_CINE_URL:withCloud?url:"", CP_PANEL_KEY:key});}
    catch {down();return info("No se pudo ejecutar index.js.");}
    const bot=child;
    loginTimer=setTimeout(()=>{
      if (bot===child && !active) {
        stop();info("Discord no confirmó la conexión. Revisa el token local y la red.");
      }
    },60000);
    const sync=()=>{
      if (!active || bot!==child) return;
      status("online");
      info(!withCloud?"Bot conectado en modo música.":cinema?"Discord y Cinema listos. Usa !!cine en un canal de voz.":"Bot conectado. Esperando a Cinema.");
    };
    bot.on("message",m=>{
      if(bot!==child) return;
      if(m?.event==="ready") {active=true;clearTimeout(loginTimer);}
      if(m?.event==="cinema") cinema=true;
      sync();
    });
    bot.stdout.resume();
    bot.stderr.on("data",s=>{
      if (s.toString().includes("[Audio] Corte")) info("Corte de red. Intentando recuperar la pista…");
    });
    const ended=code=>{
      if (bot!==child) return;
      down();
      if(code)info("El bot se cerró. Revisa Node, el token y las dependencias locales.");
    };
    bot.once("exit",ended);bot.once("error",()=>ended(1));
  }
  function command(line){
    switch(line) {
      case "start": return start(true);
      case "music": if(!requested) return start(false);break;
      case "invite":
        if ((child || opening) && !url) return info("Reinicia con Cloudflare para habilitar invitados.");
        if (url) return issue();
        ticket=true;info("Preparando el acceso de tus amigos…");ensure();break;
      case "revoke":
        revoke();
        if (!opening && !requested && !child) closeTunnel();
        info("Invitación revocada.");break;
      case "stop": stop();break;
    }
  }
  return {gateway, command, close(){stop();gateway.close();gateway.closeAllConnections();}};
}

if(require.main===module){
  const ui=panel((name,value)=>process.stdout.write(name+"|"+value+"\n"));
  const quit=()=>{ui.close();setTimeout(()=>process.exit(0),500).unref()};
  ui.gateway.listen(0,"127.0.0.1",()=>{
    process.stdout.write("STATUS|idle\n");
    const rl=require("node:readline").createInterface({input:process.stdin});
    rl.on("line",line=>ui.command(line.trim()));
    rl.once("close",quit);
  });
  process.once("SIGTERM",quit);
}
module.exports={panel};

