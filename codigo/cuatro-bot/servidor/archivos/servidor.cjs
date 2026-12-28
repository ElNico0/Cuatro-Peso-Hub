"use strict";
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const {Room, library, check, key} = require("./sala.cjs");

const root = path.join(__dirname, "catalogo");
const web = path.join(__dirname, "web");
const mime = {
  jpg: "image/jpeg",
  ts: "video/mp2t",
  m3u8: "application/vnd.apple.mpegurl"
};
const assets = new Map([
  ["/logo.webp", ["logo.webp", "image/webp"]],
  ["/inter.woff2", ["inter.woff2", "font/woff2"]],
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/cine.css", ["cine.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/vendor.js", ["vendor.js", "text/javascript; charset=utf-8"]]
]);

async function readBody(req) {
  check(req.headers["content-type"]?.split(";")[0] === "application/json", "Se requiere JSON.");
  let text = "";
  for await (const b of req) {
    text += b.toString();
    check(text.length <= 4096, "Solicitud demasiado grande.", 413);
  }
  try {
    const obj = JSON.parse(text);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return obj;
  } catch {
  }
  check(false, "Datos inválidos.");
}

// Solo la cuenta principal de Discord gestiona la lista permanente.
function createHosts(config, file) {
  const primary = config.hosts[0];
  const fixed = new Set(config.hosts);
  const snowflake = /^\d{16,22}$/;
  let byGuild = new Map();
  if (file && fs.existsSync(file)) {
    const saved = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    if (saved?.version !== 1 || !saved.servers || typeof saved.servers !== "object" ||
        Array.isArray(saved.servers)) throw Error("Formato de anfitriones incorrecto.");
    for (const [guild, ids] of Object.entries(saved.servers)) {
      if (!snowflake.test(guild) || !Array.isArray(ids) ||
          ids.some(id => typeof id !== "string" || !snowflake.test(id))) {
        throw Error("Revisa los ID de anfitriones guardados.");
      }
      byGuild.set(guild, new Set(ids));
    }
  }

  function list(guild) {
    return [...new Set([...fixed, ...(byGuild.get(guild) || [])])];
  }
  function has(guild, user) {
    return fixed.has(user) || byGuild.get(guild)?.has(user) === true;
  }
  function save(guild, user, add) {
    const groups = new Map(byGuild);
    const ids = new Set(groups.get(guild));
    if (add) ids.add(user);
    else ids.delete(user);
    if (ids.size) groups.set(guild, ids);
    else groups.delete(guild);
    if (file) {
      const servers = Object.fromEntries([...groups].map(([id, users]) => [id, [...users]]));
      const tmp = file + "." + key() + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify({version: 1, servers}, null, 2) + "\n",
        {flag: "wx", mode: 0o600});
      try { fs.renameSync(tmp, file); }
      finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
    }
    byGuild = groups;
  }

  function answer(m, content) {
    return m.reply({content, allowedMentions: {parse: [], repliedUser: false}});
  }
  const usage = "Usa **!!cine agregar @persona**, **!!cine quitar @persona** o **!!cine anfitriones**. " +
    "También puedes escribir el ID de Discord en lugar de la mención.";
  async function manage(m, raw, changed) {
    const guild = m.guild.id;
    if (raw.toLowerCase() === "ayuda") {
      return answer(m, "**Cuatro Peso Cinema**\n**!!cine** abre la sala o muestra la entrada. " +
        "**!!cine cerrar** termina la sesión para todos. Los anfitriones comparten los controles y la cola." +
        (m.author.id === (primary || m.guild.ownerId) ? "\n" + usage : ""));
    }
    if (m.author.id !== (primary || m.guild.ownerId)) return answer(m, "Solo el anfitrión principal administra los permisos.");
    if (/^anfitriones$/i.test(raw)) {
      const names = list(guild).filter(id => id !== primary);
      const header = "**Anfitriones de Cinema**\nPrincipal · <@" + (primary || m.guild.ownerId) + ">\n";
      if (!names.length) return answer(m, header + "No hay otros anfitriones en este servidor.\n" + usage);
      for (let i = 0; i < names.length; i += 60) {
        await answer(m, (i === 0 ? header : "**Anfitriones · continuación**\n") +
          names.slice(i, i + 60).map(id => "<@" + id + ">").join(" · "));
      }
      return;
    }
    const match = /^(agregar|quitar)\s+(?:<@!?(\d{16,22})>|(\d{16,22}))$/i.exec(raw);
    if (!match) return answer(m, usage);
    const id = match[2] || match[3];
    const add = match[1].toLowerCase() === "agregar";
    if (fixed.has(id)) return answer(m, "Esta cuenta está protegida por la configuración del bot.");
    if (has(guild, id) === add) return answer(m, add ?
      "Ya es anfitrión en este servidor." : "Esta persona no es anfitriona en este servidor.");
    if (add) {
      let target;
      try {
        target = await m.guild.members.fetch({user: id, force: true});
      } catch {
        return answer(m, "No pude verificar a esa persona en el servidor. Revisa la mención o el ID.");
      }
      if (!target || target.id !== id || target.user?.bot !== false) {
        return answer(m, "Elige una persona del servidor. No se admiten bots.");
      }
    }
    try { save(guild, id, add); }
    catch {
      return answer(m, "No pude guardar los permisos en el equipo del bot. La lista sigue igual.");
    }
    changed(guild);
    return answer(m, add ?
      "<@" + id + "> ya puede abrir y controlar las salas de este servidor. El permiso queda guardado." :
      "<@" + id + "> dejó de ser anfitrión en este servidor.");
  }
  return {has, list, manage, save, fixed};
}


function createCinema(client, config, opts = {}) {
  const rooms = new Map(), tickets = new Map(), sessions = new Map();
  const folder = opts.folder || root;
  const cloud = opts.cloud;
  const hosts = createHosts(config, opts.hostsFile);
  // Open controls remain the default. Each server can opt into named hosts.
  const policyFile=opts.hostsFile && path.join(path.dirname(opts.hostsFile),'modo-anfitriones.json')
  const restricted=new Set(policyFile && fs.existsSync(policyFile)?JSON.parse(fs.readFileSync(policyFile,'utf8')):[])
  const canHost=(guild,id)=>(opts.group===true&&!restricted.has(guild))||hosts.has(guild,id)
  function hostView(guild){
    const g=client.guilds.cache.get(guild)
    return {restricted:restricted.has(guild),hosts:hosts.list(guild).map(id=>({id,fixed:hosts.fixed.has(id),name:String(g?.members?.cache?.get(id)?.displayName||'').slice(0,72)}))}
  }
  function editHost({guild,user,action}){
    const reject=safe=>{throw Object.assign(Error(),{safe})}
    const task=pending.then(async()=>{
      const g=client.guilds.cache.get(guild)
      if(!g||!/^\d{16,22}$/.test(guild))reject('Selecciona un servidor de Discord disponible.')
      if(action==='open'||action==='restrict'){
        const next=new Set(restricted)
        if(action==='restrict')next.add(guild);else next.delete(guild)
        if(policyFile)require('./nube.cjs').atomic(policyFile,[...next])
        restricted.clear();for(const id of next)restricted.add(id)
        rolesChanged(guild)
        return action==='restrict'?'Solo los anfitriones pueden controlar la sala.':'Todos los miembros del canal pueden controlar la sala.'
      }
      if(!['add','remove'].includes(action)||typeof user!=='string'||!/^\d{16,22}$/.test(user))reject('Usa el ID de Discord del usuario.')
      if(hosts.fixed.has(user))reject('Esta cuenta pertenece a la configuración principal.')
      const add=action==='add'
      if(hosts.has(guild,user)===add)reject(add?'Ya es anfitrión.':'Ese ID no es anfitrión.')
      if(add){
        const target=await g.members.fetch({user,force:true})
        if(!target||target.id!==user||target.user?.bot!==false)reject('Elige un miembro del servidor que no sea un bot.')
      }
      hosts.save(guild,user,add)
      rolesChanged(guild)
      return add?'Anfitrión agregado.':'Anfitrión eliminado.'
    })
    pending=task.catch(()=>{})
    return task
  }
  let pending = Promise.resolve();

  function keepOpen(room, leaving) {
    const available = id => id !== leaving && canHost(room.guild, id) && member(room, id);
    if (available(room.host)) return;
    const ids = [...room.viewers.keys(), ...hosts.list(room.guild)];
    const next = ids.find(available);
    if (!next) return close(room);
    room.host = next;
    room.name = room.viewers.get(next)?.name ||
      client.guilds.cache.get(room.guild)?.voiceStates.cache.get(next)?.member?.displayName ||
      "Anfitrión";
  }

  function rolesChanged(guild) {
    for (const room of rooms.values()) {
      if (room.guild !== guild) continue;
      room.rev++;
      keepOpen(room);
    }
  }
  let lastRefresh = 0, catalog = new Map();
  function refresh(force = false) {
    if (force || Date.now() - lastRefresh > 5000) {
      catalog = library(folder);
      if (cloud) cloud.merge(catalog);
      lastRefresh = Date.now();
    }
    return catalog;
  }
  function member(room, id) {
    return client.guilds.cache.get(room.guild)?.voiceStates.cache.get(id)?.channelId ===
      room.channel;
  }
  function close(room) {
    rooms.delete(room.channel);
    for (const table of [tickets, sessions]) {
      for (const [k, s] of table)
        if (s.room === room) table.delete(k);
    }
  }
  function checkRoom(room, id) {
    check(room && rooms.get(room.channel) === room,
      "La sala se cerró. Vuelve a entrar desde Discord.",
      403);
    check(member(room, id), "Debes estar en el canal de voz de la sala.", 403);
  }
  function issue(room, user, table, ttl) {
    checkRoom(room, user.id);
    const token = key();
    table.set(token, {room, user, expires: Date.now() + ttl});
    return token;
  }
  function getSession(token) {
    const s = sessions.get(token);
    check(s && s.expires > Date.now(), "La sesión caducó. Vuelve a entrar desde Discord.", 401);
    checkRoom(s.room, s.user.id);
    return s;
  }
  function login(body) {
    const value = tickets.get(body.ticket);
    tickets.delete(body.ticket);
    check(value && value.expires > Date.now(), "Pase usado o vencido. Pide otro en Discord.", 401);
    return {session: issue(value.room, value.user, sessions, 12 * 3600000)};
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      room.tick();
      if (now - room.last > 1200000) close(room);
      else keepOpen(room);
    }
    for (const table of [tickets, sessions]) {
      for (const [k, s] of table)
        if (s.expires <= now || !member(s.room, s.user.id)) table.delete(k);
    }
  }, 3000);
  timer.unref();

  async function handle(req, res) {
    if (process.env.CP_PANEL_KEY && req.headers["x-cp-internal"] !== process.env.CP_PANEL_KEY) {
      res.writeHead(403); return res.end();
    }
    const url = new URL(req.url, "http://localhost");
    const p = url.pathname;
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const json = data => {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(data));
    };
    if (req.method === "GET" && assets.has(p)) {
      const [name, type] = assets.get(p);
      res.setHeader("Content-Type", type);
      res.setHeader("Content-Security-Policy",
        "default-src 'self'; script-src 'self'; connect-src 'self'; media-src 'self' blob:; img-src 'self' data:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
      return res.end(await fs.promises.readFile(path.join(name==="vendor.js" && opts.web ? opts.web : web, name)));
    }
    if (req.method === "POST" && p === "/login") return json(await login(await readBody(req)));
    if (req.method === "POST" && ["/state", "/control"].includes(p)) {
      const body = await readBody(req);
      const {room, user} = getSession(body.session);
      if (p === "/control") room.action(user.id, body, refresh(["add","replace","playQueued"].includes(body.action)));
      return json(room.state(user, refresh()));
    }
    const media = p.match(
      /^\/media\/([a-f0-9]{48})\/([a-f0-9-]{36})\/(cover\.jpg|master\.m3u8|v\d{2,4}\.m3u8|v\d{2,4}_\d{6,8}\.ts)$/);
    check(media && (req.method === "GET" || req.method === "HEAD"), "No disponible.", 404);
    const [, token, id, name] = media;
    const {room, user} = getSession(token);
    const visible = room.current?.id === id ||
      (name === "cover.jpg" &&
        (room.queue.some(x => x.id === id) || (room.canControl(user.id) && refresh().has(id))));
    check(visible, "Este video no está en reproducción.", 403);
    const file = path.join(folder, id, name);
    const stat = await fs.promises.lstat(file).catch(() => null);
    if (!stat?.isFile()) {
      const asset = cloud?.part(id, name);
      check(asset, "No se encontró el segmento.", 404);
      let data;
      if (req.method !== "HEAD") {
        try { data = await asset.bytes(); }
        catch {
          console.warn("[Cinema] OneDrive no respondió. Revisa la conexión y actualiza el catálogo.");
          check(false, "OneDrive no pudo cargar el fragmento.", 503);
        }
        // Se comprueba de nuevo el pase si cambió la sala durante la descarga.
        getSession(token);
        check(room.current?.id === id || (name === "cover.jpg" &&
          (room.queue.some(x => x.id === id) || room.canControl(user.id))), "Fuera de la sala.", 403);
      }
      res.setHeader("Content-Type", mime[name.split(".").pop()]);
      res.setHeader("Content-Length", asset.length);
      return res.end(data);
    }
    res.setHeader("Content-Type", mime[name.split(".").pop()]);
    res.setHeader("Content-Length", stat.size);
    if (req.method === "HEAD") return res.end();
    const stream = fs.createReadStream(file);
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  }
  const server = http.createServer((req, res) => handle(req, res).catch(e => {
    if (res.headersSent) return res.destroy();
    res.writeHead(e.status || 500, {"Content-Type": "application/json; charset=utf-8"});
    res.end(JSON.stringify({error: e.status ? e.message : "No se pudo procesar la petición."}));
  }));
  server.on("close", () => {
    clearInterval(timer);
  });

  async function command(m) {
    if (!m.guild || m.author.bot || !/^!!cine(?:\s|$)/i.test(m.content)) return;
    if (m.webhookId) return;
    const raw = m.content.slice("!!cine".length).trim();
    if (raw && raw.toLowerCase() !== "cerrar") {
      if (!/^(ayuda|anfitriones|agregar|quitar)(?:\s|$)/i.test(raw))
        return m.reply("Usa !!cine ayuda para ver los comandos.");
      // Conserva el orden de los cambios aunque verificar al miembro demore.
      const task = pending.then(() => hosts.manage(m, raw, rolesChanged));
      pending = task.catch(() => {});
      return task;
    }
    const channel = m.member?.voice?.channel;
    if (!channel) return m.reply("Entra a un canal de voz para abrir el cine.");
    let room = rooms.get(channel.id);
    if (raw.toLowerCase() === "cerrar") {
      if (!room || !room.canControl(m.author.id))
        return m.reply("Solo un anfitrión del canal puede cerrar la sala.");
      close(room);
      return m.reply("Sala cerrada. Los pases dejaron de funcionar.");
    }
    if (!config.url)
      return m.reply("Inicia Cuatro Peso Bot con Cloudflare activado en el Hub para abrir Cinema.");
    if (!room) {
      if (!canHost(m.guild.id, m.author.id))
        return m.reply("Pídele a un anfitrión autorizado que abra la sala.");
      room = new Room(m.guild.id, channel.id, m.author.id, m.member.displayName);
      room.canControl = id => canHost(room.guild, id) && member(room, id);
      rooms.set(channel.id, room);
    }
    const buttons = [
      {type: 2, style: 1, label: "Entrar al navegador", custom_id: "cine:web:" + room.id}
    ];
    const card = {
      embeds: [{
        color: 0xff526d,
        title: "🍿  Cuatro Peso Cinema",
        description: "Pide tu pase personal para ver la película en el navegador. Quédate en el canal de voz.",
        fields: [
          {name: "Abrió la sala", value: room.name, inline: true},
          {name: "Canal de voz", value: channel.name, inline: true}
        ]
      }],
      components: [{type: 1, components: buttons}],
      allowedMentions: {parse: []}
    };
    if (m.channel.id === channel.id) return m.channel.send(card);
    try {
      await channel.send(card);
      return m.reply("La entrada está en el chat de <#" + channel.id + ">.");
    } catch {
      return m.reply(
        "Necesito permiso para enviar mensajes e insertar enlaces en el chat del canal de voz.");
    }
  }

  function diagnostic(err) {
    const code = String(err?.code ?? "");
    const status = Number(err?.status);
    const tag = /^\d{3,7}$/.test(code) || ["ECONNRESET", "ETIMEDOUT", "ENOTFOUND",
      "InteractionAlreadyReplied", "UND_ERR_CONNECT_TIMEOUT"].includes(code) ? code : "sin código";
    return tag + (Number.isInteger(status) && status >= 100 && status <= 599 ? " HTTP " + status : "");
  }

  async function button(i) {
    if (!i.isButton() || !i.customId.startsWith("cine:")) return;
    try {
      await respond(i);
    } catch (err) {
      console.error("[Cinema] Botón sin respuesta · " + diagnostic(err));
    }
  }

  async function respond(i) {
    const [, kind, id] = i.customId.split(":");
    const room = rooms.get(i.channelId);
    if (!room || room.id !== id || !member(room, i.user.id)) {
      return i.reply(
        {content: "Entra al canal de voz y usa la tarjeta más reciente de !!cine.", flags: 64});
    }
    if (kind === "web" && config.url) {
      const ticket = issue(
        room, {id: i.user.id, name: i.member?.displayName || i.user.username}, tickets, 90000);
      return i.reply({
        flags: 64,
        content: "Tu pase personal dura 90 segundos y solo se puede usar una vez. No lo compartas.",
        components: [{
          type: 1,
          components: [
            {type: 2, style: 5, label: "Abrir película", url: config.url + "/#pase=" + ticket}
          ]
        }]
      });
    }
    return i.reply({flags: 64, content: "Usa la tarjeta más reciente de !!cine."});
  }

  function voice(oldState, newState) {
    if (oldState.channelId === newState.channelId) return;
    const room = rooms.get(oldState.channelId);
    if (!room) return;
    keepOpen(room, oldState.id);
    room.viewers.delete(oldState.id);
    for (const table of [sessions, tickets])
      for (const [k, s] of table) {
        if (s.room === room && s.user.id === oldState.id) table.delete(k);
      }
  }
  function setURL(url){
    if(url!==config.url)for(const room of rooms.values())close(room);
    config.url=url;
  }
  return {server, rooms, command, button, voice, handle, refresh,setURL,hostView,editHost};
}

function instalar(client, options = {}) {
  const local=options.local || __dirname;
  if (process.send && process.env.CP_PANEL_KEY) {
    const ready = () => { if (process.connected) process.send({event:"ready"}); };
    client.once("clientReady", ready);
    client.once("ready", ready);
    process.once("disconnect", () => process.exit(0));
  }
  const file = path.join(local, "config.local.json");
  if (!fs.existsSync(file))
    return console.warn(
      "[Cinema] Falta ejecutar CONFIGURAR.cmd. El resto del bot sigue disponible.");
  try {
    const c = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    check(Array.isArray(c.hosts) && (c.hosts.length || options.group===true) && c.hosts.every(x => /^\d{16,22}$/.test(x)),
      "Revisa el ID del anfitrión.");
    if (process.env.CP_PANEL_KEY) c.url = "";
    if (process.env.CP_CINE_URL) c.url = process.env.CP_CINE_URL;
    if (c.url) {
      const u = new URL(c.url);
      check(u.protocol === "https:" && u.origin === c.url,
        "Usa una dirección HTTPS sin ruta ni barra final.");
    }
    check(fs.existsSync(path.join(local, "web", "vendor.js")), "Ejecuta REPARAR.cmd desde el ZIP extraido.");
    const app = createCinema(client, c, {
      group: options.group, folder: path.join(local,"catalogo"), web:path.join(local,"web"),
      cloud: require("./nube.cjs").cloud(),
      hostsFile: path.join(local, "anfitriones.local.json")
    });
    options.watch?.(app);
    if(options.group)process.on("message",msg=>{
      if(msg?.event!=="url" || typeof msg.url!=="string" || (msg.url && !/^https:\/\/[a-zA-Z0-9.-]+$/.test(msg.url)))return;
      app.setURL(msg.url);
      if(process.connected)process.send({event:"active",value:!!msg.url});
    });
    console.log(c.url ? "[Cinema] Acceso por navegador listo." :
      "[Cinema] Falta la URL del túnel. Usa ABRIR-CINEMA.cmd para iniciar el bot.");
    const safe = fn => (...args) =>
      Promise.resolve(fn(...args))
        .catch(() => console.error(
                 "[Cinema] Falló una acción de Discord. Revisa los permisos del canal de voz."));
    app.server.on(
      "error", err => console.error("[Cinema] No se pudo abrir el puerto 3817.", err.code));
    app.server.listen(3817, "127.0.0.1", () => {
      if (process.connected && process.env.CP_PANEL_KEY) process.send({event:"cinema"});
      client.on("messageCreate", safe(app.command));
      client.on("interactionCreate", safe(app.button));
      client.on("voiceStateUpdate", safe(app.voice));
      console.log("[Cinema] Disponible en 127.0.0.1:3817 · Usa !!cine en voz.");
    });
  } catch (e) {
    console.error(
      "[Cinema] Revisa config.local.json y, si existe, anfitriones.local.json.", e.status ? e.message : "");
  }
}
module.exports = {
  instalar,
  createCinema
};
