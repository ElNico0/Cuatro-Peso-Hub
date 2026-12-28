"use strict";

// Los primeros reintentos continúan en la misma descarga. Si yt-dlp termina
// por un corte, se vuelve a extraer la URL y FFmpeg descarta el audio ya oído.
const retryFlags = {
  encoding: "utf-8", socketTimeout: 12, retries: 8, fragmentRetries: 8,
  extractorRetries: 3, retrySleep: ["http:exp=0.5:4","fragment:exp=0.5:4","extractor:exp=1:4"],
  abortOnUnavailableFragments: true
};
const transient = /10054|ECONNRESET|ConnectionResetError|Connection (?:reset|broken|aborted)|timed out|ETIMEDOUT|remote end closed|incomplete read|HTTP Error 50[0234]/i;
function attempt(s,t,launch,finish,playerStatus) {
  const seq = t.sequence = (t.sequence || 0) + 1;
  if (s.current !== t) return;
  const live = () => s.current === t && t.sequence === seq;
  let log = "", errors = "";
  const fail = (stage, err) => {
    if (!live()) return;
    const cause = [log, err?.message || err].join(" ");
    if (!/403:|429:|private video|sign in/i.test(cause) && transient.test(cause) &&
        (t.repairs || 0) < 2 && !t.live) {
      t.sequence++;
      clearTimeout(t.timer);
      t.repairs = (t.repairs || 0) + 1;
      t.resumeAt = (t.resumeAt || 0) + (t.resource?.playbackDuration || 0) / 1000;
      if (s.player.state.status === playerStatus.Paused) t.pauseAgain = true;
      t.resource = null;
      s.player.stop(true);
      for (const p of [t.yt, t.ff]) if (p && p.exitCode == null && !p.killed) p.kill();
      const next = t.sequence;
      console.warn("[Audio] Corte de red. Recuperación "+t.repairs+"/2, segundo "+Math.floor(t.resumeAt));
      t.timer = setTimeout(() => {
        if (s.current === t && t.sequence === next) attempt(s,t,launch,finish,playerStatus);
      }, 1000*t.repairs);
      return;
    }
    finish(s,t,stage,err);
  };
  t.timer = setTimeout(()=>fail("Inicio de audio",log || "Tiempo de espera agotado."),90000);
  try {
    const {yt, ff, play} = launch(t.resumeAt || 0);
    t.yt = yt; t.ff = ff;
    yt.stderr.on("data",d => {log=(log+d).slice(-4096)});
    yt.stdout.on("error",e => fail("yt-dlp",e));
    yt.catch(e => fail("yt-dlp",log || e));
    ff.stderr.on("data",d => {errors=(errors+d).slice(-2048)});
    ff.on("error",e=>fail("FFmpeg",e));
    ff.on("close",code=>{
      if (code !== 0 && live()) fail("FFmpeg",errors || log || "Salida "+code);
    });
    ff.stdin.on("error",e=>{if(e.code!=="EPIPE")fail("Entrada de FFmpeg",e)});
    ff.stdout.on("error",e=>fail("Salida de FFmpeg",e));
    // Evita que FFmpeg publique un fin normal antes de conocer la salida de yt-dlp.
    let ended=false, success=false;
    const end=()=>{if(live() && ended && success && !ff.stdin.writableEnded)ff.stdin.end()};
    yt.stdout.on("end",()=>{ended=true;end()});
    yt.once("close",code=>{
      if (!live())return;
      if (code !== 0) return fail("yt-dlp",log || "Salida "+code);
      success=true;end();
    });
    yt.stdout.pipe(ff.stdin,{end:false});
    play();
  } catch(e) {fail("Reproducción",e)}
}
module.exports = {retryFlags,attempt,transient};

