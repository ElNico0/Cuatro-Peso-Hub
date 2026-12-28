"use strict";
const assert = require("node:assert/strict");
const {Writable, Readable} = require("node:stream");
const {finished} = require("node:stream/promises");
const {createCinema} = require("./servidor.cjs");
const {Room} = require("./sala.cjs");
const {integrate} = require("./instalar.cjs");

async function testHosts() {
  const fs = require("node:fs");
  const path = require("node:path");
  const temp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "cinema-roles-"));
  const hostsFile = path.join(temp, "anfitriones.local.json");
  const owner = "111111111111111111", guest = "222222222222222222";
  const bot = "333333333333333333", another = "444444444444444444";
  const server = "555555555555555555", other = "666666666666666666";
  const config = {hosts: [owner], url: "https://test.invalid"};
  const options = {hostsFile, folder: temp};
  const voices = new Map([owner, guest, another].map(id => [id, {channelId: "v"}]));
  const guild = {id: server, voiceStates: {cache: voices}, members: {
    fetch: async ({user}) => {
      if (![guest, another, bot].includes(user)) throw Error("No es miembro");
      return {id: user, user: {bot: user === bot}};
    }
  }};
  const client = {guilds: {cache: new Map([[server, guild]])}};
  let app = createCinema(client, config, options);
  async function send(id, text, where = guild) {
    let response;
    const channel = {id: "v", name: "Amigos", send: data => { response = data }};
    await app.command({guild: where, channel, author: {id}, content: "!!cine " + text,
      member: {voice: {channel}, displayName: id}, reply: data => {
        if (data.allowedMentions) assert.deepEqual(data.allowedMentions.parse, []);
        response = data.content || data;
      }});
    return response;
  }

  try {
    assert.match(await send(guest, ""), /autorizado/);
    assert.match(await send(owner, "agregar <@" + bot + ">"), /bots/);
    assert.match(await send(owner, "agregar <@&" + guest + ">"), /Usa/);
    assert.match(await send(owner, "agregar " + other), /verificar/);
    assert.match(await send(owner, "quitar " + owner), /protegida/);
    await send(owner, "");
    const room = app.rooms.get("v");
    const catalog = new Map([["film",{id:"film",title:"Prueba",duration:180}]]);
    const watch = () => room.state({id:guest,name:"Amigo"},catalog);
    const act = (id, action, rev = room.rev) => room.action(id, {action, id:"film",rev}, catalog);
    assert.equal(watch().host, false);
    assert.match(await send(owner, "agregar <@!" + guest + ">"), /guardado/);
    assert.match(await send(owner, "agregar " + guest), /Ya es/);
    assert.equal(watch().host, true);
    assert.equal(watch().catalog.length, 1);
    assert.match(await send(guest, "agregar " + another), /principal/);
    assert.match(await send(guest, "quitar " + guest), /principal/);
    assert.match(await send(owner, "anfitriones"), new RegExp(guest));
    assert(!(await send(owner, "anfitriones", {...guild,id:other})).includes(guest));
    act(guest, "add");
    const rev = room.rev;
    act(owner, "play");
    assert.throws(() => act(guest, "pause", rev), {status:409});
    act(guest, "pause");
    act(guest, "add");
    assert.match(await send(owner, "quitar <@" + guest + ">"), /dejó/);
    assert.equal(watch().host,false);
    assert.equal(watch().catalog.length,0);
    assert.throws(() => act(guest,"play"),{status:403});
    assert.equal(room.queue.length,1);
    assert.match(await send(guest,"cerrar"),/Solo/);
    await send(owner,"agregar " + guest);
    await send(owner,"agregar " + another);
    act(owner,"play");
    voices.delete(owner);
    app.voice({id:owner,channelId:"v"},{id:owner,channelId:null});
    assert.equal(room.host,guest);
    assert.equal(watch().playing,true);
    assert.equal(app.rooms.get("v"),room);
    await send(owner,"quitar " + guest);
    assert.equal(room.host,another);
    assert.equal(room.queue.length,1);
    assert.equal(watch().host,false);
    assert.equal(watch().current.id,"film");
    app.server.emit("close");
    app = createCinema(client,config,options);
    assert.match(await send(guest,""),/autorizado/);
    await send(another,"");
    assert.equal(app.rooms.get("v").host,another);
    await send(another,"cerrar");
    assert.equal(app.rooms.size,0);
    await send(another,"");
    voices.delete(another);
    app.voice({id:another,channelId:"v"},{id:another,channelId:null});
    assert.equal(app.rooms.size,0);
    console.log("OK · Anfitriones, permisos por servidor, revocación, continuidad y reinicio.");
  } finally {
    app.server.emit("close");
    if (fs.existsSync(hostsFile)) fs.unlinkSync(hostsFile);
    fs.rmdirSync(temp);
  }
}


async function tests() {
  await testHosts();
  const mock = "const client = new Client({});\nclient.login(\"EJEMPLO\");\n";
  const installed = integrate(mock);
  assert.equal(integrate(installed), installed);
  assert(installed.endsWith("client.login(\"EJEMPLO\");\n"));

  let time = 10000;
  const room = new Room("g", "c", "host", "Nico", () => time);
  const host = {id: "host", name: "Nico"}, viewer = {id: "friend", name: "Amigo"};
  const movie = {id: "one", title: "1", duration: 100};
  const list = new Map([["one", movie], ["two", {...movie, id: "two", title: "2"}]]);
  const act = (action, id, value) =>
    room.action("host", {action, id, value, rev: room.rev}, list);
  act("add", "one");
  act("add", "two");
  act("play");
  time += 46500;
  const late = room.state(viewer, list);
  assert.equal(late.position, 46.5);
  assert.equal(late.catalog.length, 0);
  assert.equal(room.state(host, list).viewers.length, 2);
  assert.throws(
    () => room.action("friend", {action: "pause", rev: room.rev}, list), {status: 403});
  assert.throws(() => room.action("host", {action: "pause", rev: 0}, list), {status: 409});
  act("pause");
  time += 15000;
  assert.equal(room.position(), 46.5);
  assert.equal(room.state(host, list).viewers.length, 1);
  act("seek", null, 99);
  act("play");
  time += 1500;
  assert.equal(room.state(host, list).current.id, "two");
  assert.equal(room.position(), 0);
  act("add", "one");
  act("remove", null, 0);
  assert.equal(room.queue.length, 0);

  const voices = new Map([["host", {channelId: "voice"}], ["friend", {channelId: "voice"}]]);
  const guild = {id: "g", voiceStates: {cache: voices}};
  const client = {guilds: {cache: new Map([["g", guild]])}, user: {id: "app"}};
  const app = createCinema(client, {hosts: ["host"], url: "https://test.invalid", secret: "unused"});
  async function call(url, body) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []);
    Object.assign(
      req, {url, method: body ? "POST" : "GET", headers: {"content-type": "application/json"}});
    const data = [];
    const res = new Writable({
      write(chunk, _, done) {
        data.push(chunk);
        done();
      }
    });
    res.setHeader = () => {};
    res.writeHead = code => res.statusCode = code;
    app.server.emit("request", req, res);
    await finished(res);
    const bytes = Buffer.concat(data);
    return {status: res.statusCode || 200, bytes, json: () => JSON.parse(bytes)};
  }
  try {
    let card;
    const channel = {id: "voice", name: "Amigos", send: c => { card = c }};
    const msg = {
      guild,
      channel,
      author: {id: "host"},
      member: {voice: {channel}, displayName: "Nico"},
      content: "!!cine"
    };
    await app.command(msg);
    const buttons = card.components[0].components;
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].label, "Entrar al navegador");
    assert(buttons[0].custom_id.startsWith("cine:web:"));
    async function getPass(id, customId = buttons[0].custom_id) {
      let result;
      await app.button({isButton: () => true, channelId: "voice", customId,
        user: {id, username: id}, reply: p => {result = p}});
      assert.equal(result.flags, 64);
      const link = result.components?.[0].components[0].url;
      if (link) assert(link.startsWith("https://test.invalid/#pase="));
      return link?.split("=")[1];
    }
    assert.equal(await getPass("stranger"), undefined);
    assert.equal(await getPass("host", buttons[0].custom_id.replace(":web:", ":app:")), undefined);
    const ticket = await getPass("host");
    const session = (await call("/login", {ticket})).json().session;
    assert(session);
    assert.equal((await call("/login", {ticket})).status, 401);
    assert.equal((await call("/login", {code: "mock123"})).status, 401);
    const guest = (await call("/login", {ticket: await getPass("friend")})).json().session;
    assert(guest);
    assert.equal((await call("/state", {session: guest})).json().host, false);
    assert.equal((await call("/control", {session: guest, action: "play", rev: 0})).status, 403);
    assert.equal((await call("/config.local.json")).status, 404);
    const movies = (await call("/state", {session})).json().catalog;
    if (movies.length) {
      const id = movies[0].id;
      const path = "/media/" + guest + "/" + id + "/";
      assert.equal((await call(path + "master.m3u8")).status, 403);
      assert.equal((await call("/control", {session, action: "add", id, rev: 0})).status, 200);
      const master = (await call(path + "master.m3u8")).bytes.toString();
      assert(master.includes("#EXTM3U"));
      for (const name of master.match(/v\d+\.m3u8/g)) {
        const playlist = (await call(path + name)).bytes.toString();
        const first = playlist.match(/v\d+_\d+\.ts/)[0];
        assert.equal((await call(path + first)).bytes[0], 0x47);
      }
      console.log("OK · HLS, control de acceso y segmentos.");
    }
    voices.delete("friend");
    assert.equal((await call("/state", {session: guest})).status, 403);
    app.voice({channelId: "voice", id: "host"}, {channelId: null});
    assert.equal((await call("/state", {session})).status, 401);
    console.log(
      "OK · Cola, sincronización, permisos, pases, voz, botón web e instalación.");
  } finally {
    app.server.emit("close");
  }
}
tests().catch(e => {
  console.error(e);
  process.exitCode = 1
});
