"use strict";

const get = id => document.getElementById(id);
const video = get("movie");
const screenBox = get("screen");
const local = location.protocol === "file:";
const icons = {
  film: "M3 5h18v14H3z M7 5v14M17 5v14M3 10h4M3 14h4M17 10h4M17 14h4M7 12h10",
  play: "M6 4l13 8-13 8z",
  pause: "M8 5v14M16 5v14",
  next: "M5 5l11 7-11 7zM19 5v14",
  volume: "M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6M19 6q6 6 0 12",
  silent: "M3 9h4l5-4v14l-5-4H3zM16 9l6 6M22 9l-6 6",
  pip: "M3 4h18v16H3z M12 12h6v5h-6z M6 7l3 3 M6 10h3V7",
  back: "M3 4h18v16H3z M12 12h6v5h-6z M9 10L6 7 M6 10V7h3",
  full: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"
};
function icon(button, name, title) {
  button.innerHTML =
    "<svg viewBox=\"0 0 24 24\" width=\"21\" height=\"21\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\" stroke-linecap=\"round\"><path d=\"" +
    icons[name] + "\"/></svg>";
  if (title) {
    button.title = title;
    button.setAttribute("aria-label", title);
  }
}
document.querySelectorAll("[data-icon]").forEach(el => icon(el, el.dataset.icon));

let state, hls, session, mediaKey = "", tab = 0, dragging = false, toastTimer, hideTimer;
let anchor = 0, stamp = 0, sent = 0, applied = 0, busy = false, needClick = false, seen = "",
    fatal = false;
const fmt = t => {
  const n = Math.floor(Number.isFinite(t) ? Math.max(t, 0) : 0);
  const pad = v => String(v).padStart(2, "0");
  return (n >= 3600 ? Math.floor(n / 3600) + ":" : "") + pad(Math.floor(n / 60) % 60) + ":" +
    pad(n % 60);
};
const media = (m, name) => "/media/" + session + "/" + m.id + "/" + name;
function toast(s) {
  get("toast").textContent = s;
  get("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => get("toast").hidden = true, 4200);
}
function terminate(reason) {
  fatal = true;
  closeFloating();
  video.pause();
  hls?.destroy();
  video.removeAttribute("src");
  video.load();
  get("empty").hidden = false;
  get("headline").textContent = "Sala no disponible";
  get("hint").textContent = reason;
  get("connect").textContent = "Sin conexión";
  get("connect").className = "badge";
  for (const id of ["controls", "browse", "pick", "unlock", "resync"])
    get(id).hidden = true;
  get("catalog").close();
  get("items").replaceChildren();
}
async function api(route, data) {
  const r = await fetch(route, {
    cache: "no-store",
    signal: AbortSignal.timeout(16000),
    ...(data ? {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(data)
    } :
               {})
  });
  const result = await r.json();
  if (!r.ok)
    throw Object.assign(new Error(result.error || "No se pudo conectar."), {status: r.status});
  return result;
}
async function authorize() {
  const ticket = new URLSearchParams(location.hash.slice(1)).get("pase");
  history.replaceState(null, "", location.pathname);
  if (!ticket) throw Error("Pulsa Entrar al navegador en la tarjeta de !!cine para obtener tu pase.");
  session = (await api("/login", {ticket})).session;
}

function node(tag, value, cls) {
  const el = document.createElement(tag);
  if (value != null) el.textContent = value;
  if (cls) el.className = cls;
  return el;
}
function entry(m, action, pos, current = false) {
  const row = node("div", null, "entry");
  const thumb = node(local ? "span" : "img", local ? "▶" : null, "thumb");
  if (!local) {
    thumb.alt = "";
    thumb.loading = "lazy";
    thumb.src = media(m, "cover.jpg");
  }
  const desc = node("div");
  desc.append(
    node("b", m.title), node("small", (current ? "En pantalla · " : "") + fmt(m.duration) +
      (local ? "" : " · " + (m.storage || "Local"))));
  row.append(thumb, desc);
  if (state.host && (action || current)) {
    const cmd = current ? "drop" : action === "add" ? "replace" : "playQueued";
    const label = current ? "Retirar" : state.current?.id === m.id && action === "add" ? "Reiniciar" : "Ver ahora";
    const quick = node("button", label, current ? "retirar" : "ahora");
    quick.title = current ? "Retirar de la pantalla y continuar con la cola" : label + " · " + m.title;
    quick.setAttribute("aria-label", quick.title);
    quick.onclick = () => {
      if (action === "add") get("catalog").close();
      act(cmd, pos, m.id);
    };
    row.append(quick);
  }
  if (action) {
    const b = node("button", action === "add" ? "＋" : "✕");
    b.title = (action === "add" ? "Añadir a la cola · " : "Quitar de la cola · ") + m.title;
    b.setAttribute("aria-label", b.title);
    b.onclick = () => {
      if (action === "add") get("catalog").close();
      act(action, pos, m.id);
    };
    row.append(b);
  }
  return row;
}
function showList() {
  if (!state) return;
  const list = get("items");
  const {queue, viewers, current, host} = state;
  get("queueTab").classList.toggle("chosen", tab === 0);
  get("viewerTab").classList.toggle("chosen", tab === 1);
  get("queueTab").querySelector("span").textContent = queue.length;
  get("viewerTab").querySelector("span").textContent = viewers.length;
  list.replaceChildren();
  if (tab === 1) {
    for (const u of viewers) {
      const person = node("div", null, "person");
      person.append(node("span", u.name.slice(0, 1).toUpperCase()),
        node("b", u.name + (u.me ? " (tú)" : "")),
        node("small", u.host ? "Anfitrión" : "Espectador"));
      list.append(person);
    }
  } else {
    if (current) list.append(entry(current, null, null, true));
    queue.forEach((m, i) => list.append(entry(m, host ? "remove" : null, i)));
    if (!queue.length)
      list.append(
        node("p", current ? "No hay más películas en cola." : "La cola está vacía.", "blank"));
  }
}
function showCatalog() {
  const s = get("search").value.trim().toLocaleLowerCase();
  const el = get("library");
  el.replaceChildren();
  for (const m of state.catalog)
    if (m.title.toLocaleLowerCase().includes(s)) el.append(entry(m, "add"));
  if (!el.children.length)
    el.append(node("p",
      s ? "Sin coincidencias." :
          "Arrastra una película a PREPARAR.cmd en tu PC. Aparecerá aquí cuando termine.",
      "blank"));
}
function browse() {
  if (local) return get("files").click();
  get("search").value = "";
  showCatalog();
  get("catalog").showModal();
}
get("search").oninput = showCatalog;
get("dismiss").onclick = () => get("catalog").close();
get("pick").onclick = get("browse").onclick = browse;
get("queueTab").onclick = () => {
  tab = 0;
  showList();
};
get("viewerTab").onclick = () => {
  tab = 1;
  showList();
};

function loadMovie(m, position) {
  if (!m) closeFloating();
  video.pause();
  hls?.destroy();
  hls = null;
  needClick = false;
  get("unlock").hidden = true;
  get("quality").replaceChildren(new Option("Auto", "-1"));
  get("quality").disabled = true;
  video.playbackRate = 1;
  video.removeAttribute("src");
  video.removeAttribute("poster");
  video.load();
  if (!m) return;
  if (local) {
    video.src = m.src;
    return;
  }
  video.poster = media(m, "cover.jpg");
  const url = media(m, "master.m3u8");
  if (Cinema.Hls.isSupported()) {
    hls = new Cinema.Hls({
      startPosition: position,
      capLevelToPlayerSize: true,
      maxBufferLength: 24,
      backBufferLength: 15,
      enableWorker: false
    });
    hls.on(Cinema.Hls.Events.MANIFEST_PARSED, () => {
      hls.levels.forEach((v, i) => get("quality").add(new Option(v.height + "p", String(i))));
      get("quality").disabled = hls.levels.length === 0;
      sync(true);
    });
    hls.on(Cinema.Hls.Events.ERROR, (_, e) => {
      if (!e.fatal) return;
      toast("El video se interrumpió. Pulsa Sincronizar para reintentar.");
      mediaError = true;
    });
    hls.loadSource(url);
    hls.attachMedia(video);
  } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = url;
  } else {
    toast("Este navegador no admite HLS. Prueba con Chrome o Edge.");
  }
}
let mediaError = false;
get("quality").onchange = () => {
  if (hls) hls.nextLevel = Number(get("quality").value);
};
function expected() {
  if (!state?.current) return 0;
  return Math.min(
    state.current.duration, anchor + (state.playing ? (performance.now() - stamp) / 1000 : 0));
}
function tryPlay() {
  if (!video.paused || needClick || video.ended) return;
  video.play().catch(e => {
    if (e.name === "NotAllowedError") {
      needClick = true;
      get("unlock").hidden = false;
    }
  });
}
function sync(force = false) {
  if (!state?.current || local || fatal || !video.readyState || dragging) return;
  const delta = expected() - video.currentTime;
  if (force || Math.abs(delta) > 1.4 || (!state.playing && Math.abs(delta) > .12)) {
    if (Math.abs(delta) > .06) video.currentTime = expected();
  }
  video.playbackRate = state.playing && Math.abs(delta) > .20 ? (delta > 0 ? 1.04 : .96) : 1;
  if (state.playing)
    tryPlay();
  else {
    video.pause();
    get("unlock").hidden = true;
    needClick = false;
  }
}
function render(next, rtt = 0) {
  const prev = state;
  const key = next.epoch + ":" + (next.current?.id || "none");
  const changed = key !== mediaKey;
  const names =
    JSON.stringify([next.host, next.viewers, next.queue.map(x => x.id), next.catalog.map(x => [x.id, x.storage])]);
  if (prev && prev.host !== next.host) {
    dragging = false;
    if (!next.host) {
      get("catalog").close();
      get("library").replaceChildren();
    }
    toast(next.host ? "Ya puedes controlar la sala como anfitrión." : "Ahora estás como espectador.");
  }
  state = next;
  anchor = next.position + (next.playing ? rtt / 2000 : 0);
  stamp = performance.now();
  get("empty").hidden = !!next.current;
  get("headline").textContent = next.host ? "Tu sala está lista" : "Esperando al anfitrión";
  get("hint").textContent = local ? "Elige un video local para probar los controles." :
    next.host                     ? "Elige la primera película de la sesión." :
                                    "La película empezará cuando el anfitrión la elija.";
  get("title").textContent = next.current?.title || "Cuatro Peso Cinema";
  const leaders = next.viewers.filter(u => u.host).map(u => u.name + (u.me ? " (tú)" : ""));
  get("owner").textContent = local ? "Vista previa local · Solo en este equipo" :
    leaders.length > 1 ? "Anfitriones · " + leaders.join(", ") :
    "Anfitrión · " + (leaders[0] || next.hostName);
  get("mode").textContent = !next.current ? "SALA PRIVADA" :
    next.playing                          ? "EN REPRODUCCIÓN" :
                                            "EN PAUSA";
  get("controls").hidden = !next.current;
  get("browse").textContent = local ? "Agregar video" : next.current ? "Elegir otra película" : "Abrir catálogo";
  get("browse").hidden = get("pick").hidden = !next.host;
  get("play").hidden = get("next").hidden = !next.host;
  get("next").disabled = !next.queue.length;
  get("resync").hidden = local || !next.current;
  get("seek").disabled = !next.host;
  get("seek").max = next.current?.duration || 1;
  icon(get("play"), next.playing ? "pause" : "play", next.playing ? "Pausar" : "Reproducir");
  if (changed) {
    mediaKey = key;
    mediaError = false;
    loadMovie(next.current, expected());
  }
  if (changed || names !== seen) {
    seen = names;
    showList();
    if (get("catalog").open) showCatalog();
  }
  if (!local) sync(changed || prev?.rev !== next.rev);
}
async function update(action, value, id) {
  if (fatal) return;
  const seq = ++sent;
  const start = performance.now();
  try {
    const result =
      await api(action ? "/control" : "/state", {session, action, value, id, rev: state?.rev});
    if (seq < applied || (state && result.rev < state.rev) || fatal) return;
    applied = seq;
    get("connect").textContent = "Sincronizado";
    get("connect").className = "badge ok";
    render(result, performance.now() - start);
  } catch (e) {
    if (action && (e.status === 403 || e.status === 409)) {
      toast(e.message);
      return update();
    }
    if (e.status === 401 || e.status === 403) return terminate(e.message);
    get("connect").className = "badge";
    get("connect").textContent = "Reconectando…";
    if (action) toast(e.message);
  }
}
async function act(action, value, id) {
  if (!state?.host || busy) return;
  if (local) return localAction(action, value);
  busy = true;
  try {
    await update(action, value, id);
  } finally {
    busy = false;
  }
}
get("play").onclick = () => act(state.playing ? "pause" : "play");
get("next").onclick = () => act("next");
get("seek").oninput = () => {
  dragging = true;
};
get("seek").onchange = () => {
  dragging = false;
  act("seek", Number(get("seek").value));
};
get("seek").onpointercancel = () => {
  dragging = false;
};
get("unlock").onclick = () => {
  needClick = false;
  get("unlock").hidden = true;
  tryPlay();
};
get("resync").onclick = async () => {
  await update();
  if (fatal) return;
  if (mediaError) {
    mediaError = false;
    loadMovie(state.current, expected());
  }
  sync(true);
};
video.onloadedmetadata = () => sync(true);
video.oncanplay = () => sync();
video.onwaiting = () => {
  if (!local && state?.playing) get("connect").textContent = "Cargando…";
};
video.onended = () => {
  if (!local) return update();
  if (state.queue.length) return localAction("next");
  state.playing = false;
  render(state);
};
video.onerror = () => {
  if (local && video.getAttribute("src"))
    toast("Formato no compatible con el navegador. Prueba un MP4 H.264.");
};
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && session) update();
});
get("mute").onclick = () => {
  video.muted = !video.muted;
};
get("volume").oninput = () => {
  video.volume = Number(get("volume").value);
  video.muted = false;
};
video.onvolumechange = () => {
  icon(get("mute"),
    video.muted || !video.volume ? "silent" : "volume",
    video.muted ? "Activar sonido" : "Silenciar");
  get("volume").value = video.muted ? 0 : video.volume;
};
video.volume = .8;

// La ventana nativa usa el mismo video y no abre una segunda sesión.
const pip = get("pip");
function isFloating() {
  return document.pictureInPictureElement === video ||
    video.webkitPresentationMode === "picture-in-picture";
}

function floatingChanged() {
  const active = isFloating() && !fatal && !!state?.current;
  get("floating").hidden = !active;
  pip.setAttribute("aria-pressed", String(active));
  icon(pip, active ? "back" : "pip", active ? "Volver a esta pestaña" : "Ventana flotante");
  get("full").disabled = active;
  screenBox.classList.toggle("detached", active);
  wake();
  if (!active && !fatal && session && state?.current) update();
}

async function closeFloating() {
  try {
    if (document.pictureInPictureElement === video) await document.exitPictureInPicture();
    else if (video.webkitPresentationMode === "picture-in-picture") video.webkitSetPresentationMode("inline");
  } catch {
    if (!fatal) toast("Usa el botón de regreso de la ventana flotante.");
  }
}

let changingView = false;
pip.onclick = async () => {
  if (changingView || !state?.current || fatal) return;
  if (isFloating()) return closeFloating();
  if (!video.readyState || video.readyState < 2) return toast("Espera a que cargue la película.");
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
    toast("Pulsa otra vez Ventana flotante para abrirla.");
    return;
  }
  screenBox.classList.remove("big");
  changingView = true;
  try {
    if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === "function") {
      await video.requestPictureInPicture();
    } else if (video.webkitSupportsPresentationMode?.("picture-in-picture")) {
      video.webkitSetPresentationMode("picture-in-picture");
    } else {
      toast("Usa la opción de imagen en imagen de tu navegador o abre la sala en Chrome o Edge.");
    }
  } catch {
    toast("El navegador bloqueó la ventana flotante. Revisa el permiso de imagen en imagen.");
  } finally {
    changingView = false;
  }
};
get("returnVideo").onclick = closeFloating;
for (const event of ["enterpictureinpicture", "leavepictureinpicture", "webkitpresentationmodechanged"]) {
  video.addEventListener(event, floatingChanged);
}

// Los controles multimedia del sistema también respetan el rol de la sala.
if (navigator.mediaSession?.setActionHandler) {
  for (const action of ["play", "pause"]) {
    try {
      navigator.mediaSession.setActionHandler(action, () => {
        if (fatal || !state?.current) return;
        if (!state.host) {
          sync(true);
          toast("Los anfitriones controlan la reproducción.");
          return;
        }
        if (state.playing !== (action === "play")) act(action);
        else sync(true);
      });
    } catch { /* El navegador administra este control. */ }
  }
}

get("full").onclick = async () => {
  if (isFloating()) await closeFloating();
  if (document.fullscreenElement) return document.exitFullscreen();
  if (screenBox.classList.contains("big")) return screenBox.classList.remove("big");
  try {
    await screenBox.requestFullscreen();
  } catch {
    screenBox.classList.add("big");
    toast("Vista ampliada en el navegador.");
  }
};
document.onkeydown = e => {
  if (e.key === "Escape") screenBox.classList.remove("big");
};
function wake() {
  clearTimeout(hideTimer);
  screenBox.classList.remove("sleep");
  hideTimer = setTimeout(() => {
    if (!video.paused && !isFloating()) screenBox.classList.add("sleep");
  }, 3000);
}
screenBox.onpointermove = screenBox.onpointerdown = wake;
video.onplay = wake;
video.onpause = wake;
setInterval(() => {
  if (!state?.current || fatal) return;
  if (!dragging) get("seek").value = video.currentTime;
  const at = dragging ? Number(get("seek").value) : video.currentTime;
  get("clock").textContent = fmt(at) + " / " + fmt(state.current.duration);
}, 240);

// Vista previa sin credenciales. Los archivos seleccionados no salen del navegador.
function localAction(action, value) {
  if (action === "play") {
    if (video.ended) video.currentTime = 0;
    state.playing = true;
    tryPlay();
  }
  if (action === "pause") {
    state.playing = false;
    video.pause();
  }
  if (action === "seek") video.currentTime = value;
  if (action === "remove") state.queue.splice(value, 1);
  if (action === "playQueued" || action === "drop") {
    state.current = state.queue.splice(action === "drop" ? 0 : value, 1)[0] || null;
    state.epoch++;
    state.playing = !!state.current;
    state.position = 0;
    render(state);
    if (state.playing) tryPlay();
    return;
  }
  if (action === "next" && state.queue.length) {
    state.current = state.queue.shift();
    state.epoch++;
    render(state);
    if (state.playing) tryPlay();
  }
  render(state);
}
get("files").onchange = async e => {
  for (const file of Array.from(e.target.files)) {
    const src = URL.createObjectURL(file);
    const v = document.createElement("video");
    const duration = await new Promise(resolve => {
      v.preload = "metadata";
      v.onloadedmetadata = () => resolve(v.duration);
      v.onerror = () => resolve(0);
      v.src = src;
    });
    if (!duration || !Number.isFinite(duration)) {
      toast("El navegador no puede abrir este archivo.");
      URL.revokeObjectURL(src);
      continue;
    }
    const m = {id: src, title: file.name, duration, src};
    if (state.current)
      state.queue.push(m);
    else
      state.current = m;
    render(state);
  }
  e.target.value = "";
};

async function start() {
  if (local) {
    get("connect").textContent = "Vista previa";
    render({
      host: true,
      current: null,
      viewers: [{name: "Tú", host: true}],
      catalog: [],
      queue: [],
      epoch: 0,
      playing: false,
      position: 0
    });
    return;
  }
  await authorize();
  const poll = async () => {
    await update();
    if (!fatal) setTimeout(poll, 1200);
  };
  poll();
}
start().catch(e => terminate(e.message || "No se pudo abrir la sala."));
