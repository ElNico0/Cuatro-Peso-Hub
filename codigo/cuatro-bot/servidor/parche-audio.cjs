"use strict";
const vm=require("node:vm");
function patch(source) {
  if (source.includes("const cpNetwork = require(")) return source;
  const nl=source.includes("\r\n")?"\r\n":"\n";
  let s=source.replace(/\r\n/g,"\n");
  function edit(a,b) {
    const first=s.indexOf(a);
    if(first<0 || s.indexOf(a,first+1)>=0) throw Error("No se reconoce la versiÃ³n de audio de index.js. Se conserva el archivo.");
    s=s.replace(a,()=>b);
  }
  edit("const shared = {",'const cpNetwork = require("./cine/audio.cjs");\nconst shared = {');
  edit("  socketTimeout: 15,\n  retries: 2,\n  extractorRetries: 2,", "  ...cpNetwork.retryFlags,");
  edit("player: createAudioPlayer()", "player: createAudioPlayer({behaviors:{maxMissedFrames: 3000}})");
  edit("    track.started = true;", "    track.started = true;\n    if (track.pauseAgain) { track.pauseAgain = false; s.player.pause(); }");
  edit("    duration: timeText(item),",'    live: item.is_live || item.live_status === "is_live",\n    duration: timeText(item),');
  edit("      retries: 0,", "      fragmentRetries: 0,\n      retries: 0,");
  const from=s.indexOf("function playNext(server) {");
  const to=s.indexOf("\n// 13 ",from);
  if(from<0 || to<=from || !s.slice(from,to).includes("server.player.play(track.resource)"))throw Error("No se reconociÃ³ el reproductor.");
  s=s.slice(0,from)+"function playNext(server) {\n  if (server.current || !server.queue.length) return;\n  const track = server.queue.shift();\n  server.current = track;\n  track.key = randomUUID();\n\n  cpNetwork.attempt(server, track, seconds => {\n    const yt = ytdlp.exec(track.url, {\n      ...shared, checkFormats: true, noPlaylist: true, f: format, o: \"-\"\n    }, {buffer: false, windowsHide: true});\n    track.yt = yt;\n    const ff = spawn(ffmpegPath, [\n      \"-hide_banner\", \"-loglevel\", \"error\", \"-i\", \"pipe:0\",\n      ...(seconds > 0 ? [\"-ss\", seconds.toFixed(3)] : []),\n      \"-vn\", \"-c:a\", \"libopus\", \"-ar\", \"48000\", \"-ac\", \"2\", \"-f\", \"opus\", \"pipe:1\"\n    ], {windowsHide: true});\n    return {\n      yt, ff,\n      play() {\n        track.resource = createAudioResource(ff.stdout, {inputType: StreamType.OggOpus});\n        server.player.play(track.resource);\n      }\n    };\n  }, finish, AudioPlayerStatus);\n}\n\n"+s.slice(to);
  try { new vm.Script("(function(){\n"+s+"\n})") } catch { throw Error("No pude comprobar index.js. No se guardaron cambios."); }
  return s.replace(/\n/g,nl);
}
module.exports={patch};

