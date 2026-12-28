"use strict";

// Portable Discord client based on Cuatro Peso Bot Optimizado.
// 02 · Discord y música ────────────────────────────────────────────────

const { randomUUID } = require("node:crypto");

const {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  escapeMarkdown,
} = require("discord.js");

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  demuxProbe,
  AudioPlayerStatus,
  StreamType,
  entersState,
  VoiceConnectionStatus,
} = require("@discordjs/voice");

const { spawn, spawnSync } = require("node:child_process");
const engine = require("yt-dlp-exec");
const binary = require("node:path").join(__dirname,"node_modules","yt-dlp-exec","bin","yt-dlp.exe");
const ytdlp = typeof engine.create === "function" ? engine.create(binary) : engine;
const ffmpegPath = require("node:path").resolve(__dirname,"../apps/melodia/bin/ffmpeg.exe");

// 04 · Configuración del bot ───────────────────────────────────────────

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildVoiceStates,
  ],
});

const servers = new Map();

/* Configuración del reproductor */
const format = "bestaudio[acodec=opus]/bestaudio/best[acodec!=none]";

// La salida binaria va por stdout. Con "-o -", yt-dlp imprime estos datos en stderr.
const META_PREFIX = "CP_META:";
const METADATA = "before_dl:" + META_PREFIX +
  "%(.{id,title,track,artist,artists,uploader,channel,duration,is_live,thumbnail})j";

// Solo se guardan datos de la tarjeta. Las direcciones de audio caducan.
const cards = new Map();
const CARD_TTL = 15 * 60 * 1000;
const CARD_LIMIT = 150;

// Cada paquete Opus dura 20 ms. Esperamos hasta 25 s si se agota el audio
// almacenado y el flujo sigue abierto. Una pista terminada se cierra normalmente.
const MAX_MISSED_FRAMES = 25_000 / 20;
const RESET_ERROR = /\b10054\b|ECONNRESET|ConnectionResetError|connection reset by peer/i;

const shared = {
  ignoreConfig: true,
  jsRuntimes: "node:" + process.execPath,
  ffmpegLocation: ffmpegPath,
  encoding: "utf-8",
  socketTimeout: 15,

  // Permitir que yt-dlp reintente en el mismo proceso, sin volver a encolar la pista.
  retries: 6,
  fragmentRetries: 6,
  retrySleep: ["http:exp=0.5:2", "fragment:exp=0.5:2"],
  extractorRetries: 2,
  noProgress: true,
};

const PINK = 0xDB5985;
const muted = {
  parse: []
};
const EMPTY = {
  content: "",
  embeds: [],
  components: [],
  allowedMentions: muted
};
const sameRoom = "Entra al mismo canal de voz que el bot para controlar la música.";

// Ejecutar con node index.js --diagnostico para probar sin iniciar sesión.
if (process.argv[2] === "--diagnostico") {
  diagnose().catch(error => {
    console.error("[Diagnóstico]", detail(error));
    process.exitCode = 1;
  });
  return;
}

require("./cine/servidor.cjs").instalar(client);

// 06 · Comandos de texto ───────────────────────────────────────────────

client.on("messageCreate", async (message) => {
  if (message.author.bot) {
    return;
  }

  // Música  ·  Reproducir, pausar y gestionar la cola

  const [rawCommand, input] = message.content.trim().split(/\s+/);
  const cmd = rawCommand === "!!play" ? "!!p" : rawCommand;

  if (!["!!p", "!!queue", "!!skip", "!!stop", "!!pause", "!!resume", "!!leave"].includes(cmd)) {
    return;
  }

  try {
    await musicCommand(message, cmd, input);
  } catch (e) {
    console.error("[Música]", detail(e));
    await message.reply("No pude completar el comando de música. Revisa la consola.")
      .catch(() => {});
  }
});

// 07 · Reproducción y controles ────────────────────────────────────────

async function musicCommand(message, cmd, input) {
  const guildId = message.guild.id;
  const s = servers.get(guildId) || createServer(guildId);

  if (cmd === "!!queue") {
    return message.reply(queueView(s));
  }

  const channel = message.member?.voice?.channel;
  if (!channel || (voiceId(s) && voiceId(s) !== channel.id)) {
    return message.reply(sameRoom);
  }

  if (cmd !== "!!p") {
    const error = control(s, cmd.slice(2));

    if (error) {
      return message.reply(error);
    }
    if (cmd === "!!leave") {
      return message.reply("👋 Salí del canal");
    }
    if (cmd === "!!stop") {
      return message.reply("⏹️ Música detenida y cola vaciada.");
    }
    return;
  }

  let url;

  try {
    url = youtubeURL(input || "");
  } catch {
    return message.reply("Usa `!!p` seguido de un enlace de YouTube.");
  }

  const generation = s.generation;
  const status = await message.channel.send("🔍 Leyendo enlace de YouTube…");
  const discard = () => status.delete().catch(() => {});
  let stage = "yt-dlp";

  try {
    const id = singleVideoId(url);
    const cached = id && cards.get(id);
    const fresh = cached && cached.expires > Date.now();

    // Al iniciar una pista, el mismo proceso obtiene el audio y los datos.
    // Para una lista o una petición en cola interesa conocer los títulos antes.
    const direct = id && (!s.current || fresh);
    const info = direct ? (fresh ? cached.data : { id }) : await readInfo(url);

    if (s.generation !== generation) {
      return discard();
    }

    const requester = {
      name: clean(
        message.member.displayName || message.author.globalName || message.author.username, 80),
      avatar: message.member.displayAvatarURL({ size: 64 })
    };

    const tracks = [];

    for (const item of info.entries || [info]) {
      if (!item) {
        continue;
      }

      try {
        tracks.push(makeTrack(item, info.entries ? null : url, requester, message.channel));
      } catch {
        // Omitir las entradas sin una URL válida.
      }
    }

    if (!tracks.length) {
      throw new Error("No se encontraron videos disponibles.");
    }

    stage = "Voz de Discord";

    if (message.member.voice.channelId !== channel.id ||
      (voiceId(s) && voiceId(s) !== channel.id)) {
      return status.edit(sameRoom);
    }

    if (!voiceId(s)) {
      const conn = joinVoiceChannel(
        { channelId: channel.id, guildId, adapterCreator: channel.guild.voiceAdapterCreator });

      s.connection = conn;

      conn.on("error", err => {
        console.error("[Voz]", detail(err));
        if (s.connection === conn && s.current) {
          finish(s, s.current, "Voz de Discord", err);
        }
      });

      conn.subscribe(s.player);
    }

    const active = s.current;
    for (const track of tracks) {
      s.queue.push(track);
    }

    if (active) {
      renderCard(s, active);
      const added =
        tracks.length === 1 ? "**" + label(tracks[0].title) + "**" : countText(tracks.length);

      await status.edit({ content: "✅ En cola · " + added, allowedMentions: muted })
        .catch(() => {});
    } else {
      tracks[0].card = status;
      playNext(s);
    }
  } catch (err) {
    if (generation !== s.generation) {
      return discard();
    }

    if (stage === "Voz de Discord" && !s.current && voiceId(s) &&
      s.connection.state.status !== VoiceConnectionStatus.Ready) {
      s.connection.destroy();
      s.connection = null;
    }

    console.error("[" + stage + "]", detail(err));
    await status.edit("❌ Falló " + stage + " al preparar el enlace. Revisa la consola.")
      .catch(() => {});
  }
}

function control(s, action) {
  const t = s.current;

  if (action === "stop" || action === "leave") {
    s.generation++;
    s.queue.length = 0;

    if (t) {
      finish(s, t, null, null, "stop");
    }

    if (action === "leave") {
      if (voiceId(s)) {
        s.connection.destroy();
      }
      s.connection = null;
    }
    return;
  }

  if (!t) {
    return "No hay música reproduciéndose.";
  }
  if (action === "skip") {
    finish(s, t, null, null, "skip");
  } else if (action === "pause" && !s.player.pause()) {
    return "La canción ya está en pausa o está cargando.";
  } else if (action === "resume" && !s.player.unpause()) {
    return "La canción no está en pausa.";
  }
}

// 08 · Botones de Discord ──────────────────────────────────────────────

client.on("interactionCreate", async interaction => {
  if (!interaction.isButton() || !interaction.inGuild()) {
    return;
  }

  const match = /^cp:([a-f0-9-]+):(pause|resume|skip|stop|queue)$/.exec(interaction.customId);
  if (!match) {
    return;
  }

  const [, key, action] = match;
  const privateReply = body => interaction.reply({ ...body, flags: MessageFlags.Ephemeral });

  try {
    const s = servers.get(interaction.guildId);
    const t = s?.current;

    if (!t || key !== t.key || (t.card && t.card.id !== interaction.message.id)) {
      return await privateReply({ content: "Esta tarjeta ya no está activa." });
    }

    if (action === "queue") {
      return await privateReply(queueView(s));
    }

    if (!voiceId(s) ||
      interaction.guild.voiceStates.cache.get(interaction.user.id)?.channelId !== voiceId(s)) {
      return await privateReply({ content: sameRoom });
    }

    const error = control(s, action);
    if (error) {
      return await privateReply({ content: error });
    }

    await interaction.deferUpdate();
  } catch (e) {
    console.error("[Botones de música]", detail(e));
  }
});

// 09 · Enlaces y metadatos de YouTube ──────────────────────────────────

function singleVideoId(url) {
  const u = new URL(url);

  if (u.searchParams.has("list")) {
    return null;
  }

  let id;

  if (u.hostname.endsWith("youtu.be")) {
    id = u.pathname.split("/")[1];
  } else if (u.pathname === "/watch") {
    id = u.searchParams.get("v");
  } else {
    id = u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})\/?$/)?.[1];
  }

  return /^[\w-]{11}$/.test(id || "") ? id : null;
}

function applyMetadata(server, track, line) {
  if (server.current !== track) {
    return;
  }

  try {
    const data = JSON.parse(line.slice(META_PREFIX.length));

    if (!data.title || data.id !== singleVideoId(track.url)) {
      return;
    }

    const updated = makeTrack(data, track.url, track.requester, track.channel);
    Object.assign(track, updated);

    if (!data.is_live) {
      cards.delete(data.id);
      cards.set(data.id, { data, expires: Date.now() + CARD_TTL });

      if (cards.size > CARD_LIMIT) {
        cards.delete(cards.keys().next().value);
      }
    }

    if (track.started) {
      renderCard(server, track);
    }
  } catch {
    // Si falta un campo, continuar con la tarjeta básica y el audio.
  }
}

function youtubeURL(value) {
  const u = new URL(value.trim().replace(/^<(.+)>$/, "$1"));

  if (!["https:", "http:"].includes(u.protocol) || u.username || u.password || u.port ||
    !/^(?:(?:www\.|m\.|music\.)?youtube\.com|(?:www\.)?youtu\.be)$/i.test(u.hostname)) {
    throw new Error("Se necesita un enlace de YouTube.");
  }

  u.protocol = "https:";
  return u.href;
}

function detail(e) {
  const lines = String(e?.stderr || e?.message || e).trim().split(/\r?\n/);

  return (lines.find(l => /^ERROR:/i.test(l)) || lines.at(-1) || "Sin detalle")
    .replace(/https?:\/\/\S+/gi, "[URL]")
    .slice(0, 500);
}

async function readInfo(url, diagnostic = false) {
  const flags = { ...shared, dumpSingleJson: true, flatPlaylist: true, f: format };

  if (diagnostic) {
    Object.assign(flags, {
      verbose: true,
      checkFormats: true,
      noPlaylist: true,
      playlistEnd: 1,
      noCacheDir: true,
      retries: 0,
      fragmentRetries: 0,
      extractorRetries: 0
    });
  }

  const proc =
    ytdlp.exec(url, flags, { timeout: diagnostic ? 45000 : 120000, windowsHide: true });

  proc.stderr?.on("data", chunk => {
    for (const line of String(chunk).split(/\r?\n/)) {
      if (/^(WARNING:|\[debug\] JS runtimes:)/.test(line)) {
        console.warn("[yt-dlp]", detail(line));
      }
    }
  });

  const { stdout } = await proc;
  return JSON.parse(stdout);
}

// 10 · Tarjetas y cola de reproducción ─────────────────────────────────

function clean(value, length = 128) {
  return Array
    .from(String(value ?? "").replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").trim())
    .slice(0, length)
    .join("");
}

function label(value) {
  return escapeMarkdown(clean(value))
    .replaceAll("[", "［")
    .replaceAll("]", "］")
    .replaceAll("<", "‹")
    .replaceAll(">", "›")
    .replaceAll("@", "@\u200b");
}

function timeText(item) {
  if (item.is_live || item.live_status === "is_live") {
    return "En vivo";
  }

  if (item.duration == null || !Number.isFinite(+item.duration) || +item.duration < 0) {
    return clean(item.duration_string, 15) || "Sin datos";
  }

  const seconds = Math.floor(+item.duration);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const pad = n => String(n).padStart(2, "0");

  return (hours ? hours + ":" + pad(minutes) : minutes) + ":" + pad(seconds % 60);
}

function countText(n) {
  return n + (n === 1 ? " canción" : " canciones");
}

function makeTrack(item, fallback, requester, channel) {
  const id = /^[\w-]{11}$/.test(item.id ?? "") ? item.id : null;
  const url = youtubeURL(
    id ? "https://www.youtube.com/watch?v=" + id : item.webpage_url || fallback || item.url);

  const cover =
    [item.thumbnail, ...(item.thumbnails || []).slice().reverse().map(t => t?.url)].find(
      u => typeof u === "string" && /^https:\/\/[\w.-]+\.ytimg\.com\//i.test(u) &&
        u.length < 1800);

  return {
    url,
    channel,
    requester,
    title: clean(item.track) || clean(item.title) || "Video de YouTube",
    artist: clean(item.artist || item.artists?.join(", ") || item.uploader || item.channel, 90)
      .replace(/ - Topic$/i, "")
      .replaceAll("`", "’"),
    duration: timeText(item),
    thumbnail: cover || (id ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : null),
  };
}

function songLink(track) {
  return "[" + label(track.title) + "](" +
    track.url.replaceAll("(", "%28").replaceAll(")", "%29") + ")";
}

function nowPlaying(s, t) {
  const paused = !t.ended && s.player.state.status === AudioPlayerStatus.Paused;
  const heading = t.ended || (paused ? "⏸️  En pausa" : "🎧  Ahora suena ♫");

  const embed =
    new EmbedBuilder()
      .setColor(PINK)
      .setAuthor({ name: heading })
      .setDescription(songLink(t) + (t.artist ? " de `" + t.artist + "`" : ""))
      .addFields({ name: "Duración", value: "`" + t.duration + "`", inline: true }, {
        name: "En cola",
        value: "`" + countText(t.remaining ?? s.queue.length) + "`",
        inline: true
      })
      .setFooter({ text: "Pedida por " + t.requester.name, iconURL: t.requester.avatar });

  if (t.thumbnail) {
    embed.setThumbnail(t.thumbnail);
  }

  const button = (action, emoji, style) => new ButtonBuilder()
                                             .setCustomId("cp:" + t.key + ":" + action)
                                             .setStyle(style)
                                             .setEmoji(emoji)
                                             .setDisabled(Boolean(t.ended));

  const row = new ActionRowBuilder().addComponents(button("stop", "⏹️", ButtonStyle.Danger),
    button(paused ? "resume" : "pause", paused ? "▶️" : "⏸️", ButtonStyle.Secondary),
    button("skip", "⏭️", ButtonStyle.Primary),
    button("queue", "📋", ButtonStyle.Primary));

  return { ...EMPTY, embeds: [embed], components: [row] };
}

// Serializar envíos y ediciones para que una respuesta tardía no reactive botones.
function renderCard(s, t) {
  if (!t?.started) {
    return;
  }

  t.edits = (t.edits || Promise.resolve())
              .then(async () => {
                if (!t.card && t.ended) {
                  return;
                }

                const body = nowPlaying(s, t);

                if (t.card) {
                  try {
                    await t.card.edit(body);
                    return;
                  } catch (e) {
                    if (e.code !== 10008 || t.ended) {
                      throw e;
                    }
                  }
                }

                t.card = await t.channel.send(body);
              })
              .catch(e => {
                console.error("[Tarjeta de música]", detail(e));

                if (t.ended || t.warned) {
                  return;
                }

                t.warned = true;
                notify(t,
                  "No pude mostrar la tarjeta. Revisa el permiso «Insertar enlaces». " +
                    "Puedes usar !!pause, !!resume, !!skip y !!stop.");
              });

  return t.edits;
}

function queueView(s) {
  const lines = [];

  if (s?.current) {
    lines.push("**" +
        (s.player.state.status === AudioPlayerStatus.Paused ? "En pausa" : "Actual") + "** · " +
        songLink(s.current),
      "");
  }

  const queue = s?.queue || [];
  let shown = 0;

  for (const track of queue.slice(0, 10)) {
    const line = (shown + 1) + ". " + songLink(track) + " · `" + track.duration + "`";

    if (lines.join("\n").length + line.length > 3800) {
      break;
    }

    lines.push(line);
    shown++;
  }

  if (queue.length > shown) {
    lines.push("Y " + (queue.length - shown) + " más…");
  }
  if (!queue.length) {
    lines.push("No hay canciones pendientes.");
  }

  const embed = new EmbedBuilder()
                  .setColor(PINK)
                  .setAuthor({ name: "📋  Cola de reproducción" })
                  .setDescription(lines.join("\n"))
                  .setFooter({ text: countText(queue.length) + " en cola" });

  return { embeds: [embed], allowedMentions: muted };
}

// 11 · Conexión de voz por servidor ────────────────────────────────────

function createServer(guildId) {
  const s = {
    connection: null,
    player: createAudioPlayer({
      behaviors: { maxMissedFrames: MAX_MISSED_FRAMES }
    }),
    queue: [],
    current: null,
    generation: 0
  };

  servers.set(guildId, s);

  s.player.on("error", e => {
    if (s.current && s.current.resource === e.resource) {
      finish(s, s.current, "Discord", e);
    }
  });

  s.player.on(AudioPlayerStatus.Playing, (_, state) => {
    const track = s.current;

    if (!track || state.resource !== track.resource) {
      return;
    }

    clearTimeout(track.timer);
    track.started = true;
    renderCard(s, track);
  });

  s.player.on(AudioPlayerStatus.Paused, (_, state) => {
    if (s.current?.resource === state.resource) {
      renderCard(s, s.current);
    }
  });

  s.player.on(AudioPlayerStatus.Idle, old => {
    const track = s.current;

    if (!track || track.resource !== old.resource) {
      return;
    }
    if (track.started) {
      return finish(s, track);
    }

    clearTimeout(track.timer);
    track.timer =
      setTimeout(() => finish(s, track, "Audio", "No se recibieron paquetes Opus."), 350);
  });

  return s;
}

function voiceId(s) {
  if (!s?.connection || s.connection.state.status === VoiceConnectionStatus.Destroyed) {
    return null;
  }

  return s.connection.joinConfig.channelId;
}

// 12 · Gestión de pistas y procesos ────────────────────────────────────

function notify(track, msg) {
  track.channel.send({ content: msg, allowedMentions: muted }).catch(() => {});
}

function finish(s, t, stage, err, reason) {
  if (s.current !== t) {
    return;
  }

  s.current = null;
  clearTimeout(t.timer);

  if (stage) {
    t.ended = "⚠️  Error de reproducción";
  } else if (reason === "stop") {
    t.ended = "⏹️  Reproducción detenida";
  } else if (reason === "skip") {
    t.ended = "⏭️  Canción saltada";
  } else {
    t.ended = "🎧  Reproducción terminada";
  }

  t.remaining = s.queue.length;

  s.player.stop(true);

  for (const proc of [t.yt, t.ff]) {
    if (proc && proc.exitCode === null && !proc.killed) {
      proc.kill();
    }
  }

  let message;

  if (stage) {
    const reasonText = detail(err);
    console.error("[" + stage + "]", reasonText);

    if (/HTTP Error 403/i.test(reasonText)) {
      message = "❌ YouTube rechazó el audio (HTTP 403). Verifica la versión de yt-dlp.";
    } else if (stage === "yt-dlp" && RESET_ERROR.test(reasonText)) {
      message = "⚠️ Se interrumpió la conexión de audio y no se pudo recuperar esta canción.";
    } else {
      message = "❌ Falló " + stage + ". Revisa la consola del bot.";
    }
  }

  if (t.started) {
    renderCard(s, t);
  } else if (t.card) {
    t.card.edit(message || t.ended).catch(() => {});
  }

  if (message && (t.started || !t.card)) {
    notify(t, message);
  }

  if (s.queue.length) {
    playNext(s);
  } else if (!stage && reason !== "stop") {
    const generation = s.generation;

    Promise.resolve(t.edits)
      .then(() => {
        if (s.generation !== generation || s.current || s.queue.length) {
          return;
        }

        const embed =
          new EmbedBuilder()
            .setColor(PINK)
            .setAuthor({ name: "🎧  Cola terminada" })
            .setDescription(
              "No quedan más canciones por reproducir.\nUsa `!!p enlace` para agregar otra canción.");

        return t.channel.send({ embeds: [embed], allowedMentions: muted });
      })
      .catch(e => console.error("[Fin de cola]", detail(e)));
  }
}

async function playNext(server) {
  if (server.current || !server.queue.length) {
    return;
  }

  const track = server.queue.shift();
  server.current = track;
  track.key = randomUUID();

  let stage = "yt-dlp";
  const fail = (label, e) => finish(server, track, label, e);

  try {
    track.timer =
      setTimeout(() => fail("Inicio de audio", "Sin audio después de 60 segundos."), 60000);

    const yt = ytdlp.exec(track.url, {
      ...shared,
      noPlaylist: true,
      noSimulate: true,
      print: METADATA,
      checkFormats: true,
      concurrentFragments: 3,
      f: format,
      o: "-"
    }, { buffer: false, windowsHide: true });

    track.yt = yt;

    let ytLog = "";
    let pending = "";

    const lastError = () => {
      const tail = pending.startsWith(META_PREFIX) ? "" : pending;
      return (ytLog + tail).trim();
    };

    yt.catch(e => fail("yt-dlp", lastError() || e));

    // Solo se decodifica el registro. El audio de stdout sigue siendo binario.
    yt.stderr.setEncoding("utf8");
    yt.stderr.on("data", chunk => {
      const lines = (pending + chunk).split(/\r?\n/);
      pending = lines.pop().slice(-32768);

      for (const line of lines) {
        if (line.startsWith(META_PREFIX)) {
          applyMetadata(server, track, line);
          continue;
        }

        ytLog = (ytLog + line + "\n").slice(-4096);

        if (RESET_ERROR.test(line) && /Retrying/i.test(line)) {
          const attempt = line.match(/\(\d+\/\d+\)/)?.[0] || "";
          console.warn("[yt-dlp] Conexión interrumpida. Reintentando", attempt);
        }
      }
    });

    yt.stdout.on("error", e => fail("yt-dlp", e));

    // Conectar la voz y detectar el formato al mismo tiempo. Si se pulsa
    // detener o saltar durante la espera, nunca arrancar la pista anterior.
    const connection = server.connection;
    const ready = entersState(connection, VoiceConnectionStatus.Ready, 20000)
      .catch(error => {
        stage = "Voz de Discord";
        throw error;
      });

    const [audio] = await Promise.all([demuxProbe(yt.stdout, 4096), ready]);

    if (server.current !== track || server.connection !== connection) {
      audio.stream.destroy();
      return;
    }

    // WebM y Ogg con Opus estéreo a 48 kHz se reproducen sin recodificar.
    let { stream, type } = audio;

    if (type === StreamType.Arbitrary) {
      stage = "FFmpeg";
      stream = transcode(track, stream, fail, lastError);
      type = StreamType.OggOpus;
    }

    stage = "Discord";

    track.resource = createAudioResource(stream, { inputType: type });
    server.player.play(track.resource);
  } catch (e) {
    fail(stage, e);
  }
}

function transcode(track, input, fail, getLog) {
  const ff = spawn(ffmpegPath, [
    "-hide_banner", "-loglevel", "error",
    "-i", "pipe:0", "-vn",
    "-c:a", "libopus", "-ar", "48000", "-ac", "2",
    "-f", "opus", "pipe:1"
  ], { windowsHide: true });

  track.ff = ff;
  let ffLog = "";

  ff.on("error", e => fail("FFmpeg", e));
  ff.stderr.on("data", b => { ffLog = (ffLog + b).slice(-4096); });

  ff.on("close", code => {
    if (code !== 0) {
      if (/ERROR:|Giving up after/i.test(getLog())) {
        fail("yt-dlp", getLog());
      } else {
        fail("FFmpeg", ffLog || "Salida " + code);
      }
    }
  });

  ff.stdin.on("error", e => {
    if (e.code !== "EPIPE") {
      fail("Entrada de FFmpeg", e);
    }
  });

  ff.stdout.on("error", e => fail("Salida de FFmpeg", e));
  input.pipe(ff.stdin);
  return ff.stdout;
}

// 13 · Diagnóstico de audio ────────────────────────────────────────────

async function diagnose() {
  const url = youtubeURL(process.argv[3] || "https://www.youtube.com/watch?v=jNQXAC9IVRw");
  const { stdout } = await ytdlp.exec("--version", { ignoreConfig: true }, { timeout: 15000 });

  console.log("Node", process.version, "| yt-dlp", stdout);

  if (stdout.trim() < "2026.08.19") {
    console.warn(
      "Versión anterior a la corrección de HTTP 403 con Android VR. Actualiza yt-dlp con -U.");
  }

  const test = spawnSync(ffmpegPath,
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=48000:cl=stereo",
      "-t",
      "1",
      "-c:a",
      "libopus",
      "-f",
      "opus",
      "pipe:1"
    ],
    { timeout: 10000, windowsHide: true });

  if (test.error || test.status !== 0 || !test.stdout.includes("OpusHead")) {
    throw test.error || new Error("Falló la prueba FFmpeg/Opus. " + test.stderr);
  }

  console.log("OK | FFmpeg y Opus (silencio de prueba)");

  const info = await readInfo(url, true);

  if (info.entries) {
    throw new Error("Para el diagnóstico usa la URL de un video individual.");
  }
  if (!info.acodec || info.acodec === "none") {
    throw new Error("No se encontró una pista de audio.");
  }

  console.log("OK | YouTube ofreció audio", info.acodec, "| Formato", info.format_id);
  console.log(
    "Se probó el acceso al formato. Falta comprobar la reproducción completa en Discord.");
}

// Only the local Hub supplies this credential over the child IPC channel.
function startPortable(message){
  if(message?.event!=="portableLogin")return;
  process.off("message",startPortable);
  client.login(message.value).catch(err=>{
    const reason=err?.code==='TokenInvalid'||err?.status===401||err?.code===4004?'invalid':
      err?.code===4014||/disallowed intents/i.test(err?.message||'')?'intent':'network';
    if(process.connected)process.send({event:'loginFailed',reason},()=>process.exit(1));
    else process.exit(1);
  });
}
process.on("message",startPortable);

if(process.connected)process.send({event:'needLogin'});
