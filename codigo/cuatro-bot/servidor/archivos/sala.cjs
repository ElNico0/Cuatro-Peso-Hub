"use strict";
const {randomBytes} = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const key = () => randomBytes(24).toString("hex");
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), {status});
}
function library(root) {
  const result = new Map();
  if (!fs.existsSync(root)) return result;
  for (const entry of fs.readdirSync(root, {withFileTypes: true})) {
    if (!entry.isDirectory() || !/^[0-9a-f-]{36}$/.test(entry.name)) continue;
    try {
      const folder = path.join(root, entry.name);
      const {title, duration, profiles} =
        JSON.parse(fs.readFileSync(path.join(folder, "info.json"), "utf8"));
      if (typeof title === "string" && Number.isFinite(duration) && duration > 0 &&
        Array.isArray(profiles) && fs.existsSync(path.join(folder, "master.m3u8"))) {
        result.set(entry.name, {id: entry.name, title, duration, profiles});
      }
    } catch { /* Ignorar conversiones incompletas. */
    }
  }
  return result;
}

class Room {
  constructor(guild, channel, host, name, now = Date.now) {
    this.guild = guild;
    this.channel = channel;
    this.host = host;
    this.canControl = id => id === this.host;
    this.name = name;
    this.id = key();
    this.now = now;
    this.queue = [];
    this.viewers = new Map();
    this.current = null;
    this.started = null;
    this.offset = 0;
    this.rev = 0;
    this.last = now();
    this.epoch = 0;
  }

  position() {
    return this.offset +
      (this.started === null ? 0 : Math.max(0, this.now() - this.started) / 1000);
  }

  select(item, play = false) {
    this.current = item;
    this.started = play && item ? this.now() : null;
    this.offset = 0;
    this.epoch++;
    this.rev++;
  }

  tick() {
    if (this.started !== null && this.current && this.position() >= this.current.duration) {
      if (this.queue.length)
        this.select(this.queue.shift(), true);
      else {
        this.offset = this.current.duration;
        this.started = null;
        this.rev++;
      }
    }
    for (const [id, v] of this.viewers)
      if (this.now() - v.last > 12000) this.viewers.delete(id);
  }

  action(user, body, catalog) {
    check(this.canControl(user), "Solo los anfitriones pueden cambiar la sala.", 403);
    this.tick();
    const {action, id, value, rev} = body;
    check(rev === this.rev, "La sala cambió. Vuelve a intentarlo.", 409);
    const movie = this.current;
    if (action === "drop") {
      check(movie, "La pantalla ya está vacía.");
      return this.select(this.queue.shift() || null, true);
    } else if (action === "replace" || action === "playQueued") {
      const queued = action === "playQueued";
      if (queued) check(Number.isInteger(value) && value >= 0 && this.queue[value]?.id === id,
        "La cola cambió. Vuelve a elegir.");
      const item = catalog.get(id);
      check(item, "La película ya no está disponible.");
      const index = queued ? value : this.queue.findIndex(x => x.id === id);
      if (index >= 0) this.queue.splice(index, 1);
      return this.select(item, true);
    } else if (action === "add") {
      const item = catalog.get(id);
      check(item, "La película ya no está disponible.");
      if (!movie) return this.select(item);
      check(this.queue.length < 50, "La cola ya tiene 50 películas.");
      this.queue.push(item);
    } else if (action === "remove") {
      check(Number.isInteger(value) && value >= 0 && value < this.queue.length,
        "Posición inválida.");
      this.queue.splice(value, 1);
    } else if (action === "next") {
      check(this.queue.length, "No hay más películas.");
      return this.select(
        this.queue.shift(), this.started !== null || this.offset >= movie.duration);
    } else {
      check(movie, "Elige una película para comenzar.");
      switch (action) {
        case "play":
          if (this.started === null) {
            if (this.offset >= movie.duration) this.offset = 0;
            this.started = this.now();
          }
          break;
        case "pause":
          this.offset = this.position();
          this.started = null;
          break;
        case "seek":
          check(Number.isFinite(value), "Tiempo inválido.");
          this.offset = Math.max(0, Math.min(movie.duration, value));
          if (this.started !== null) this.started = this.now();
          break;
        default:
          check(false, "Acción desconocida.");
      }
    }
    this.rev++;
  }

  state(user, catalog) {
    this.tick();
    this.last = this.now();
    this.viewers.set(user.id, {name: user.name, last: this.last});
    return {
      host: this.canControl(user.id),
      hostName: this.name,
      current: this.current,
      queue: this.queue,
      epoch: this.epoch,
      rev: this.rev,
      playing: this.started !== null,
      position: this.position(),
      viewers: [...this.viewers].map(
        ([id, v]) => ({name: v.name, host: this.canControl(id), me: id === user.id})),
      catalog: this.canControl(user.id) ? [...catalog.values()] : []
    };
  }
}
module.exports = {
  Room,
  library,
  check,
  key
};
