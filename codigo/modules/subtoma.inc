<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Subtoma · Generador de subtítulos</title>
<meta name="theme-color" content="#000000">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'%3E%3Crect width='40' height='40' rx='11' fill='%236643ed'/%3E%3Cpath fill='white' d='M7 14h25l-3 5H4zm4 8h25l-3 5H8z'/%3E%3C/svg%3E">
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--panel:#111114;--raised:#1e1e24;--accent:#baa8ff;--ink:#f7f7fc;--sub:#b3b3c2;--border:#303037;--violet:#7149ed;--tint:#31264f;--pad:26px;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;color:var(--ink);background:#000000}
body,h1,h2,h3,p{margin:0}
button,input,textarea{font:inherit;color:inherit}
button{display:inline-flex;justify-content:center;align-items:center;gap:8px;cursor:pointer;white-space:nowrap;font-size:.9rem;font-weight:600;border:1px solid transparent;background:transparent;border-radius:10px;padding:0 15px;height:40px;transition:background .14s,color .14s,transform .14s}
button:active:not(:disabled){transform:scale(.97)}
button:disabled{opacity:.42;cursor:default}
:focus-visible{outline:3px solid #a996ff;outline-offset:2px}
[hidden]{display:none!important}
svg{width:18px;height:18px;flex:none;display:block}
header{background:#000;border-bottom:1px solid var(--border)}
.bar,main{width:min(92%,1290px);margin:auto}
.bar,.head,.actions,h2,h3,.brand,.number,.opt,.toggle,.stats,footer,.progtext,.controls,.row{display:flex;align-items:center}
.bar{height:76px;gap:18px}
.brand{gap:10px;font-size:1.56rem;font-weight:760;letter-spacing:-1.2px}
.brand svg{width:37px;height:37px}
h1{font-size:.97rem;line-height:1.55;font-weight:500;letter-spacing:-.15px;color:var(--sub);border-left:1px solid #393940;padding-left:18px}
#help{margin-left:auto}
.dark{background:var(--raised);border-color:#40404a;color:white}
.dark:hover:enabled{background:#34343f}
.ghost,.icon{color:#d5d5e2;padding:0 8px;height:35px}
.ghost:hover:enabled,.icon:hover:enabled{color:var(--accent);background:var(--tint)}
.icon{width:34px;padding:0;flex:none}
main{display:grid;grid-template-columns:42fr 58fr;gap:24px;margin:clamp(20px,3.8vh,44px) auto;height:clamp(675px,calc(92.4dvh - 77px),1050px)}
.panel{background:var(--panel);border-radius:20px;border:1px solid var(--border);box-shadow:0 4px 14px #23195005,0 1px 3px #23195004;display:flex;flex-direction:column;padding:0 var(--pad);min-width:0;min-height:0}
.head,.opt,.stats,footer,.progtext{justify-content:space-between}
.head{height:80px;flex:none;gap:6px}
h2,h3{letter-spacing:-.6px;gap:10px;font-size:1.32rem}
h2 svg,h3 svg{color:var(--accent);width:23px;height:23px}
.actions{gap:7px;margin-right:-7px}
.divider{background:var(--border);width:1px;height:19px}
#clear:hover,button[data-act=delete]{color:#ff8e9a}
.editor{display:flex;flex-direction:column;flex:1;min-height:0;border:1px solid #393940;border-radius:13px;background:#09090b;overflow:hidden}
.editor:focus-within{border-color:#937afe;box-shadow:0 0 0 3px #6741ed12}
textarea{background:transparent;resize:none;border:none;padding:15px 18px;line-height:1.64;outline:none!important;font-size:1.025rem;display:block;width:100%}
#script{min-height:0;flex:1;color:#ececf5}
#script::placeholder{color:#9999ab}
.stats{margin:0 16px;padding:9px 0 10px;min-height:42px;border-top:1px solid #2d2d33;gap:4px;font-size:.8125rem;color:var(--sub);flex-wrap:wrap}
.link{height:24px;color:var(--accent);font-size:.8125rem;padding:0 2px}
.link:hover{text-decoration:underline}
.settings{padding:26px 0 24px}
h3{font-size:1.08rem;letter-spacing:-.4px;gap:9px}
h3 svg{width:20px;height:20px}
.modes{display:flex;gap:3px;background:#08080a;border-radius:11px;padding:4px;margin:17px 0 19px}
.modes button{height:38px;border-radius:8px;color:var(--sub);flex:auto;font-size:.88rem;padding:0 5px;gap:6px}
.modes button:hover{background:#ffffff12}
.modes button[aria-pressed=true]{color:var(--accent);background:var(--tint);box-shadow:0 1px 5px #0004}
.modes svg{width:17px}
.opt,.toggle,#linesHelp{font-size:.93rem;color:#dedeea;font-weight:500}
.number{border:1px solid var(--border);border-radius:9px}
.number button{height:32px;width:31px}
.number svg,.progtext svg{width:15px}
#limit{appearance:textfield;-moz-appearance:textfield;width:40px;text-align:center;border:none;font-weight:650;background:none}
#limit::-webkit-inner-spin-button,#limit::-webkit-outer-spin-button{-webkit-appearance:none}
#range{margin:10px 0 17px;width:100%;appearance:none;background:transparent;display:block;height:18px;cursor:pointer}
#range::-webkit-slider-runnable-track{height:6px;border-radius:4px;background:linear-gradient(to right,#9576ff var(--at),#36363e var(--at))}
#range::-webkit-slider-thumb{appearance:none;height:18px;width:18px;border:2px solid white;box-shadow:0 1px 5px #2e175d4d;background:var(--violet);border-radius:50%;margin-top:-6px}
#range::-moz-range-track{height:6px;border-radius:4px;background:#36363e}
#range::-moz-range-progress{height:6px;background:var(--violet)}
#range::-moz-range-thumb{width:15px;height:15px;border:2px solid white;background:var(--violet);border-radius:50%}
.toggle{position:relative;gap:10px;cursor:pointer;justify-content:space-between;flex-direction:row-reverse}
.toggle input{position:absolute;opacity:0;right:0}
.track{display:block;border-radius:20px;background:#565660;width:39px;height:23px;padding:3px;flex:none}
.track:before{content:"";display:block;width:17px;height:17px;border-radius:50%;background:white;box-shadow:0 1px 3px #0002;transition:transform .2s}
input:checked+.track{background:#8765ff}
input:checked+.track:before{transform:translateX(16px)}
input:focus-visible+.track{outline:3px solid #c2b3ff}
#linesHelp{line-height:1.65;min-height:102px}
.primary{color:white;background:var(--violet)}
.primary:hover:enabled{background:#8059fb}
#generate{height:50px;flex:none;gap:10px;font-size:1rem;margin-bottom:var(--pad);border-radius:11px;box-shadow:0 3px 6px #6b45ed1c}
#generate svg{width:20px;height:20px}
#count{background:var(--tint);padding:4px 9px;color:var(--accent);font-size:.88rem;letter-spacing:0;border-radius:8px}
.preview{position:relative;isolation:isolate;overflow:hidden;flex:none;height:clamp(155px,22.5vh,260px);background:#000;border:1px solid #28282e;border-radius:13px;color:white;margin-bottom:18px}
#land,.preview:after{position:absolute;inset:0;z-index:-2;width:100%;height:100%}
.preview.scenic:after{content:"";background:linear-gradient(transparent 40%,#100c2c20 55%,#0d0927cf);z-index:-1}
.preview:not(.scenic) #land{visibility:hidden}
.preview:not(.scenic) #caption{background:transparent}
.preview:not(.scenic) .captions{bottom:56%;transform:translateY(50%);font-size:clamp(1.15rem,1.7vw,1.65rem)}
.captions{position:absolute;bottom:27%;left:6%;right:6%;text-align:center;line-height:1.42;font-size:clamp(1rem,1.43vw,1.32rem);font-weight:650;overflow-wrap:anywhere;white-space:pre-line;max-height:68%;overflow:auto}
#caption{background:#0c091fd9;border-radius:5px;box-decoration-break:clone;-webkit-box-decoration-break:clone;padding:4px 9px}
#caption:empty{display:none}
.controls{position:absolute;bottom:6px;left:12px;right:12px;gap:4px}
.controls .icon{color:white;width:30px;height:30px}
.controls .icon:hover:enabled{color:white;background:#ffffff25}
#play svg{width:17px;height:17px}
.seek{flex:1;background:#ffffff55;height:4px;position:relative;border-radius:9px;margin:0 10px}
#fill{background:white;height:100%;border-radius:9px;position:relative}
#fill:after{content:"";width:10px;height:10px;position:absolute;top:-3px;right:-5px;border-radius:50%;background:white}
#seekInput{opacity:0;position:absolute;inset:-10px 0;cursor:pointer;width:100%;margin:0}
.seek:focus-within{box-shadow:0 0 0 3px #aa94ff}
#position{font-size:.8125rem;font-variant-numeric:tabular-nums;margin:0 5px}
#list,textarea,.captions{scrollbar-width:thin;scrollbar-color:#47474f transparent}
#list{flex:1;min-height:0;overflow:auto;margin:0 -13px 0 0;padding-right:13px;overscroll-behavior:contain}
.row{gap:14px;padding:14px 10px 14px 16px;min-height:80px;border-radius:12px;border:1px solid var(--border);cursor:pointer;margin-bottom:10px;transition:background .14s}
.row:last-child{margin-bottom:0}
.row:hover{border-color:#b9acee}
.row.active{background:#201934;border-color:#8e72ff;box-shadow:inset 0 0 0 .3px #8e72ff}
.num{background:#26262f;color:#c7c7d2;font-weight:600;font-size:.82rem;display:grid;place-items:center;min-width:32px;height:32px;padding:0 4px;border-radius:9px}
.active .num{background:var(--violet);color:white}
.done .num{background:#16392e;color:#82e9c3}
.rowtext{flex:1;overflow-wrap:anywhere;line-height:1.4;min-width:0}
.rowtext small{display:block;font-size:.78rem;color:var(--sub);margin-top:4px}
.rowtext span{white-space:pre-wrap;cursor:text;display:block}
.rowtext span:hover{color:var(--accent)}
.copy{font-size:.86rem;border-color:#393941;background:var(--raised);height:35px;padding:0 12px;gap:7px;border-radius:8px}
.copy svg{width:16px}
.active .copy,.copy:hover{color:var(--accent);border-color:#8064cc}
.done .copy{color:#7ce4bd}
.more{width:27px;margin-left:-8px}
footer{border-top:1px solid var(--border);margin:17px calc(-1 * var(--pad)) 0;padding:18px var(--pad);gap:20px}
.progress{width:min(47%,222px)}
.progtext{font-size:.86rem;color:#c2c2d0;margin-bottom:6px}
#reset{height:21px;width:22px}
.meter{height:5px;background:#35353f;border-radius:10px}
#meter{background:#9576ff;border-radius:10px;height:100%;transition:width .2s}
.secondary{color:var(--accent);background:var(--tint);height:43px}
.secondary:hover:enabled{background:#453372}
#notice{font-size:.86rem;color:#ffde99;background:#382c13;padding:10px 12px;border-radius:9px;margin-bottom:12px}
.empty{display:grid;place-content:center;text-align:center;height:100%;color:var(--sub);padding:16px;line-height:1.6}
#menu,dialog{background:var(--raised);border-radius:14px;border:1px solid var(--border);box-shadow:0 14px 45px #0009;color:var(--ink)}
#menu{position:fixed;z-index:2;padding:5px}
#menu button{display:flex;justify-content:flex-start;width:100%;font-weight:500}
#menu button:hover:enabled{background:#32323b}
dialog{padding:0 24px 24px;width:min(450px,94%);max-height:93dvh}
dialog::backdrop{background:#000a}
#dialogBody{line-height:1.6;color:#e0dfeb;overflow-wrap:anywhere}
#dialogBody p+p{margin-top:14px}
#dialogBody textarea{background:#0a0a0c;border-radius:10px;border:1px solid #8064cc;height:145px;margin:10px 0;resize:vertical}
#dialogActions{display:flex;gap:8px;justify-content:flex-end;margin-top:24px;flex-wrap:wrap}
#toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);box-shadow:0 5px 20px #1112;background:#383445;color:white;border-radius:10px;padding:13px 20px;font-size:.92rem;z-index:3;max-width:90%;pointer-events:none}
#toast:empty{display:none}
@media(max-width:1120px){:root{color-scheme:dark;--panel:#111114;--raised:#1e1e24;--accent:#baa8ff;--pad:19px}.bar,main{width:95%}main{gap:16px;grid-template-columns:43fr 57fr}.modes button{font-size:.85rem}.row{gap:10px;padding:12px 7px 12px 12px}.more{margin-left:-5px}.modes svg{display:none}}
@media(max-width:920px){.copy{font-size:0;gap:0;padding:0;width:34px}.head{height:67px}.actions{gap:3px}h2{font-size:1.18rem}.bar{gap:12px}h1{font-size:.86rem}.ghost{font-size:.85rem}.num{min-width:27px;height:28px}.stats{font-size:.76rem;margin:0 10px}.secondary{padding:0 10px}.panel{border-radius:16px}}
@media(max-width:780px){.bar,main{width:min(94%,610px)}main{display:flex;flex-direction:column;height:auto;margin:16px auto 24px}.bar{height:64px}.brand{font-size:1.35rem;gap:7px}.brand svg{width:32px;height:32px}h1,#help span{display:none}.left{min-height:0}.editor{min-height:240px}.settings{padding:21px 0}.modes{margin:14px 0}.right{scroll-margin-top:10px}.preview{height:clamp(150px,35vw,215px)}#list{flex:auto;max-height:54dvh}.copy{font-size:.85rem;gap:6px;width:auto;padding:0 10px}.rowtext{font-size:1rem}#export{font-size:.82rem;height:37px;padding:0 11px}#help{width:30px}.head{height:64px}#script{min-height:190px}.empty{min-height:150px}footer{padding-block:15px}}
@media(max-width:500px){:root{color-scheme:dark;--panel:#111114;--raised:#1e1e24;--accent:#baa8ff;--pad:14px}.copy{font-size:0;gap:0;width:33px;padding:0}.actions{gap:1px}.actions .ghost{font-size:.8rem;gap:5px}.row{gap:8px;padding:11px 5px 11px 9px}.modes button{font-size:.83rem}.num{font-size:.76rem}.rowtext{font-size:.95rem}.head h2{gap:6px;font-size:1.09rem}.head h2 svg{width:20px}.secondary{font-size:.83rem}.progtext{font-size:.8rem}.stats{font-size:.75rem}footer{gap:10px}.toggle{font-size:.9rem}.bar{gap:5px}#list{padding-right:8px;margin-right:-8px}}
@media(max-width:370px){.secondary svg,.head h2 svg,.actions .divider{display:none}#export svg{display:none}.stats{margin:0 5px}.modes button{font-size:.79rem;padding:0 3px}}
</style>
<style>#exit{display:inline-flex;align-items:center;gap:7px;white-space:nowrap;flex:none;cursor:pointer}
#exit .returnArrow{display:inline-block;font:500 19px/1 system-ui}
@media(max-width:940px){.bar h1{display:none}}</style></head>
<body><script type="application/json" id="draft">null</script>
<header><div class="bar">
<div class="brand"><svg aria-hidden="true" viewBox="0 0 40 40"><rect width="40" height="40" rx="11" fill="#6945f5"/><path fill="white" d="M8 12h10l-3 6H5zm13 0h13l-3 6H18zM10 22h14l-3 6H7zm17 0h9l-3 6h-9z"/></svg>Subtoma</div>
<h1>Generador de subtítulos</h1>
<button id="help" class="ghost" title="Guía rápida"><i data-i="help"></i><span>Guía rápida</span></button>
<button id="exit" type="button" class="dark" title="Volver al Hub" aria-label="Volver al Hub"><span aria-hidden="true" class="returnArrow">←</span>Volver</button>
  <button id="export" class="dark"><i data-i="download"></i>Exportar TXT</button>
</div></header>
<main>
<section class="panel left" aria-labelledby="ghead">
<div class="head">
<h2 id="ghead"><i data-i="file"></i>Guion</h2>
<div class="actions"><button class="ghost" id="import"><i data-i="upload"></i>Importar TXT</button><input type="file" accept=".txt,text/plain" id="file" hidden>
<span class="divider"></span><button class="icon" id="clear" title="Limpiar guion y subtítulos"><i data-i="trash"></i></button></div>
</div>
<div class="editor">
<textarea id="script" placeholder="Escribe o pega aquí el guion de tu video…" aria-label="Texto del guion" spellcheck="true"></textarea>
<div class="stats"><span id="stats"></span><button id="demo" class="link">Usar ejemplo</button></div>
</div>
<div class="settings">
<h3><i data-i="settings"></i>Ajustes de corte</h3>
<div class="modes" role="group" aria-label="Dividir el texto por">
<button data-mode="chars"><i data-i="type"></i>Caracteres</button><button data-mode="words"><i data-i="words"></i>Palabras</button><button data-mode="lines"><i data-i="lines"></i>Líneas</button>
</div>
<div id="options">
<div class="opt"><label for="limit" id="limitTitle">Máximo de caracteres</label><div class="number"><button class="icon" id="less" title="Disminuir máximo"><i data-i="minus"></i></button><input id="limit" type="number" aria-labelledby="limitTitle"><button class="icon" id="more" title="Aumentar máximo"><i data-i="plus"></i></button></div></div>
<input id="range" type="range" aria-labelledby="limitTitle">
<label class="toggle"><input id="pauses" type="checkbox"><span class="track"></span>Priorizar signos de puntuación</label>
</div>
<p id="linesHelp" hidden>Se creará un subtítulo por cada línea del guion. Las líneas en blanco se omiten.</p>
</div>
<button class="primary" id="generate" title="Generar subtítulos (Ctrl + Enter)"><i data-i="scissors"></i>Generar subtítulos</button>
</section>
<section class="panel right" aria-labelledby="shead">
<div class="head"><h2 id="shead"><i data-i="cc"></i>Subtítulos <span id="count"></span></h2><div class="actions"><button class="icon" id="undo" title="Deshacer cambios en los subtítulos"><i data-i="undo"></i></button><span class="divider"></span><button class="ghost" id="all"><i data-i="copy"></i>Copiar todos</button></div></div>
<div class="preview" id="preview" aria-label="Vista previa de los subtítulos">
<img id="land" src="../../art/pixora/cover.jpg" alt="" style="object-fit:cover">
<div class="captions"><span id="caption"></span></div>
<div class="controls"><button class="icon" id="play" title="Reproducir vista previa"></button>
<div class="seek" id="seek"><div id="fill"></div><input type="range" min="0" step="1" aria-label="Subtítulo de la vista previa" id="seekInput"></div>
<div id="position"></div>
<button class="icon" id="scene" title="Mostrar paisaje" aria-pressed="false"><svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="9" r="1.6"/><path d="M4 18l5-5 3 3 5-6 4 5"/></svg></button>
<button class="icon" id="prev" title="Anterior"><i data-i="left"></i></button><button class="icon" id="next" title="Siguiente"><i data-i="right"></i></button></div>
</div>
<div id="notice" hidden>Hay cambios en el guion o los ajustes. Pulsa «Generar subtítulos» para aplicarlos.</div>
<div id="list" aria-label="Lista de subtítulos"></div>
<footer><div class="progress"><div class="progtext"><span id="progress"></span><button id="reset" class="icon" title="Reiniciar marcas de copiado"><i data-i="reset"></i></button></div><div class="meter"><div id="meter"></div></div></div><button id="copyNext" class="secondary"><i data-i="copy"></i>Copiar siguiente</button></footer>
</section>
</main>
<div id="menu" hidden><button data-act="edit"><i data-i="pencil"></i>Editar texto</button><button data-act="split"><i data-i="scissors"></i>Dividir en dos</button><button data-act="join"><i data-i="join"></i>Unir con el siguiente</button><button data-act="delete"><i data-i="trash"></i>Eliminar</button></div>
<dialog id="dialog"><div class="head"><h2 id="dialogTitle"></h2><button class="icon" id="close" title="Cerrar"><i data-i="close"></i></button></div><div id="dialogBody"></div><div id="dialogActions"></div></dialog>
<div id="toast" role="status"></div>
<script>
'use strict';
const lengthOf = s => Array.from(s).length;
const wordCount = s => (s.match(/\S+/gu)||[]).length;
function segment(text, mode, limit, pauses) {
  const result=[];
  for(const line of text.split(/\r\n?|\n|\u2028|\u2029/u)){
    if(!line.trim())continue;
    if(mode==='lines'){result.push(line.trim());continue}
    const words=line.trim().split(/\s+/u),n=words.length;
    const sizes=words.map(w=>mode==='words'?1:lengthOf(w));
    const stop=words.map((w,i)=>{
      if(/[!?…][»"”')\]]*$/u.test(w))return 2;
      if(/\.[»"”')\]]*$/u.test(w)&&!/^(?:sr|sra|srta|dr|dra|ud|uds|pág|ej|etc|[a-z])\.$/iu.test(w))return 2;
      if(/[,;:—][»"”')\]]*$/u.test(w)||/^[¿¡]/u.test(words[i+1]||''))return 1;
      return 0;
    });
    const costs=new Float64Array(n+1),next=new Uint32Array(n);
    for(let i=n-1;i>=0;i--){
      let best=Infinity,used=0;
      for(let j=i;j<n;j++){
        used+=sizes[j]+(j>i&&mode==='chars'?1:0);
        if(used>limit&&j>i)break;
        const end=j===n-1, gap=Math.max(0,1-used/limit);
        let score=costs[j+1]+1+gap*gap*(end?.75:1.3);
        if(!end&&pauses) {
          if(stop[j]===1)score-=.66;
          if(/^(?:y|o|e|el|un|una|la|los|las|de|con|a|en|su|para|que|por|al|del|mi|tu|se|pero|sin|como|lo|sus)$/iu.test(words[j]))score+=.7;
        }
        if(score<=best){best=score;next[i]=j+1}
        if((pauses&&stop[j]===2)||used>=limit)break;
      }
      costs[i]=best;
    }
    for(let i=0;i<n;i=next[i])result.push(words.slice(i,next[i]).join(' '));
  }
  return result;
}

</script>
<script>
'use strict';
const $=id=>document.getElementById(id);
const paths={
file:'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 12h8 M8 16h6',
help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2.25c-1.6 1-2 1.2-2 2.75 M12 17h.01',
upload:'M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4 M12 16V3m-5 5 5-5 5 5',
download:'M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4 M12 3v13m-5-5 5 5 5-5',
trash:'M3 6h18 M9 6V3h6v3 M5 6l1 14q0 1 2 1h8q2 0 2-1l1-14M10 10v7m4-7v7',
settings:'M3 6h4m4 0h10M3 17h10m4 0h4M11 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
type:'M4 7V4h16v3m-8-3v16m-4 0h8',
words:'M2 19 8 5l6 14M4 15h8M21 19v-5a3 3 0 0 0-6 0v2a3 3 0 0 0 6 0',
lines:'M4 5h16M4 10h12M4 15h16M4 20h10',
minus:'M5 12h14',plus:'M5 12h14M12 5v14',
scissors:'M9 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M9 18a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0M8 8l13 12M8 16 21 4',
cc:'M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3M6 12h2m4 0h6M6 16h7m3 0h2',
undo:'M4 4v6h6M4 10c6-9 17-6 17 3a7 7 0 0 1-7 7h-3',
copy:'M10 8h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2M15 5V4q0-2-2-2H5q-3 0-3 3v8q0 2 2 2h1',
reset:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',
play:'M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z',pause:'M5 4h5v16H5zM15 4h5v16h-5z',
pencil:'M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4',
join:'M3 6h7M3 12h8M3 18h7M15 5h2v14h-2M17 12h5',
close:'M6 6l12 12M18 6 6 18',dots:'M12 4a1.6 1.6 0 1 0 .01 0M12 10.4a1.6 1.6 0 1 0 .01 0M12 17a1.6 1.6 0 1 0 .01 0',check:'m4 13 5 5L20 6'
};
function icon(name){
 const solid=['play','pause','dots'].includes(name);
 return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+(solid?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(solid?0:1.9)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
document.querySelectorAll('button[title]').forEach(el=>el.setAttribute('aria-label',el.title));
const sample='Todo empezó con un viaje al sur de Chile. Buscábamos un lugar para desconectar.\n\nDespués de horas en la carretera, llegamos a un lago entre montañas. El agua parecía un espejo.\n\nNos sentamos junto a la orilla y esperamos a que cayera el sol.\n\nPor un momento, todo quedó en silencio. Ni siquiera pensamos en sacar la cámara.';
const key='subtoma-v1';
const defaults={text:sample,mode:'chars',chars:42,words:8,pauses:true,rows:[],active:0,dirty:false,edited:false,demo:true};
let state={...defaults},historyList=[],playing=false,timer,toastTimer,menuAt=0,saveError=false;
function generateRows(){return segment(state.text,state.mode,state[state.mode],state.pauses).map(text=>({text,done:false}))}
state.rows=generateRows();
try{const last=JSON.parse(document.getElementById('draft').textContent);if(last&&Array.isArray(last.rows)&&typeof last.text==='string'&&last.rows.every(r=>typeof r.text==='string'))state=last}catch{}
function toast(msg){clearTimeout(toastTimer);$('toast').textContent=msg;toastTimer=setTimeout(()=>$('toast').textContent='',2200)}
let queue=Promise.resolve(),pending='';
function save(){
 const value=JSON.stringify(state)
 if(value===pending)return
 pending=value
 queue=queue.then(async()=>{
  if(value!==pending)return
  const res=await fetch('../draft',{method:'POST',body:value})
  if(!res.ok)throw Error()
 }).catch(()=>{pending='';toast('No se pudo guardar el borrador. Exporta tu texto para conservarlo.')})
}
function remember(){
 historyList.push(JSON.stringify(state));if(historyList.length>20)historyList.shift();
 $('undo').disabled=false;
}
function modal(title,body,label,callback,cancel=true){
 pause();const d=$('dialog');$('dialogTitle').textContent=title;
 $('dialogBody').replaceChildren();
 if(typeof body==='string')$('dialogBody').textContent=body;else $('dialogBody').append(body);
 const ok=document.createElement('button');ok.className='primary';ok.textContent=label;
 const back=document.createElement('button');back.className='ghost';back.textContent='Cancelar';back.onclick=()=>d.close();
 $('dialogActions').replaceChildren(...(cancel?[back,ok]:[ok]));
 ok.onclick=()=>{if(!callback||callback()!==false)d.close()};
 d.showModal();
}
$('close').onclick=()=>$('dialog').close();
$('help').onclick=()=>{
 const b=document.createElement('div');
 b.innerHTML='<p><b>1. Pega el guion</b> sobre el ejemplo o importa un archivo TXT. El borrador se guarda en este navegador si el almacenamiento está disponible.</p><p><b>2. Elige el corte</b> por caracteres, palabras o líneas y pulsa «Generar subtítulos» (Ctrl + Enter). Se conservan las palabras enteras y los saltos de línea marcan un corte.</p><p><b>3. Revisa los textos.</b> Pulsa una frase para editarla o abre su menú para dividirla o unirla. Los cambios en la lista dejan intacto el guion. La reproducción es una simulación de lectura, sin sincronización con audio.</p><p><b>4. Copia y pega</b> en tu editor. «Copiar siguiente» toma el primer texto pendiente. Al copiar todos o exportar, cada bloque se separa con una línea en blanco.</p>';
 modal('Guía rápida',b,'Entendido',null,false);
};
const format=n=>String(n).padStart(2,'0');
const plural=(n,one,many)=>n.toLocaleString('es-CL')+' '+(n===1?one:many);
function sync(){
 $('stats').textContent=plural(wordCount(state.text),'palabra','palabras')+'  ·  '+plural(lengthOf(state.text),'carácter','caracteres');
 $('demo').textContent=state.demo?'Quitar ejemplo':'Usar ejemplo';
 $('demo').hidden=!state.demo&&!!state.text.trim();
 $('generate').disabled=!state.text.trim();
 $('clear').disabled=!state.text&&!state.rows.length;
 $('notice').hidden=!state.dirty||!state.rows.length;
 $('undo').disabled=!historyList.length;
 save();
}
function changed(){state.dirty=true;sync()}
function settings(){
 const m=state.mode,lines=m==='lines';
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===m));
 $('options').hidden=lines;$('linesHelp').hidden=!lines;
 if(lines)return;
 $('limitTitle').textContent=m==='chars'?'Máximo de caracteres':'Máximo de palabras';
 $('pauses').checked=state.pauses;
 const min=m==='chars'?8:1,max=m==='chars'?120:30;
 for(const input of [$('limit'),$('range')]){input.min=min;input.max=max;input.value=state[m]}
 $('less').disabled=state[m]<=min;$('more').disabled=state[m]>=max;
 $('range').style.setProperty('--at',100*(state[m]-min)/(max-min)+'%');
}
function setLimit(n){
 const m=state.mode;
 if(m==='lines')return;
 const v=Math.max(+$('limit').min,Math.min(+$('limit').max,Math.round(n||state[m])));
 if(v!==state[m]){state[m]=v;changed()}
 settings();
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{if(b.dataset.mode!==state.mode){state.mode=b.dataset.mode;settings();changed()}});
$('less').onclick=()=>setLimit(state[state.mode]-1);
$('more').onclick=()=>setLimit(state[state.mode]+1);
$('limit').onchange=e=>setLimit(+e.target.value);
$('range').oninput=e=>setLimit(+e.target.value);
$('pauses').onchange=e=>{state.pauses=e.target.checked;changed()};
$('script').oninput=e=>{
 const wasDemo=state.demo;
 if(!state.dirty||wasDemo)remember();
 state.text=e.target.value;state.demo=false;
 if(wasDemo&&!state.edited){pause();state.rows=[];state.active=0;drawRows()}
 changed();
};
$('script').onpaste=e=>{
 if(!state.demo||!e.clipboardData)return;
 e.preventDefault();replaceText(e.clipboardData.getData('text/plain'));
};
function replaceText(text){
 remember();pause();state.text=text;state.demo=false;
 if(!state.edited){state.rows=[];state.active=0}
 state.dirty=true;render();$('script').focus();$('script').scrollTop=0;
}
function clearAll(){
 remember();state.text='';state.demo=false;state.rows=[];state.active=0;state.dirty=false;state.edited=false;render();$('script').focus();
}
$('clear').onclick=()=>{
 if(state.demo&&!state.edited)clearAll();
 else modal('¿Limpiar el proyecto?','Se quitarán el guion, los subtítulos y las marcas de copiado.','Limpiar',clearAll);
};
$('demo').onclick=()=>{
 if(state.demo){$('clear').click();return}
 const load=()=>{remember();state={...defaults};state.rows=generateRows();render()};
 if(state.rows.length)modal('¿Cargar el ejemplo?','Se reemplazarán los subtítulos actuales.','Usar ejemplo',load);
 else load();
};
$('import').onclick=()=>$('file').click();
$('file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;e.target.value='';
 if(!/\.txt$/i.test(file.name)&&file.type!=='text/plain')return toast('Elige un archivo de texto TXT.');
 try{
 const text=(await file.text()).replace(/\r\n?/g,'\n');
 if(!text.trim())return toast('El archivo está vacío.');
 if((!state.demo&&state.text.trim())||state.edited)modal('¿Importar otro guion?','El archivo reemplazará el texto del guion.','Importar',()=>replaceText(text));
 else replaceText(text);
 }catch{toast('No se pudo abrir el archivo.')}
};
$('generate').onclick=()=>{
 if(!state.text.trim())return;
 const go=()=>{
 remember();state.rows=generateRows();state.active=0;state.dirty=false;state.edited=false;render();
 $('list').scrollTop=0;
 if(matchMedia('(max-width:780px)').matches)document.querySelector('.right').scrollIntoView({behavior:'smooth'});
 toast('Se generaron '+plural(state.rows.length,'subtítulo','subtítulos')+'.');
 };
 if(state.edited||state.rows.some(r=>r.done))modal('¿Volver a generar?','Se reemplazarán los subtítulos y se reiniciarán las marcas de copiado.','Generar',go);
 else go();
};
$('undo').onclick=()=>{if(historyList.length){state=JSON.parse(historyList.pop());render();toast('Cambio deshecho')}};
function progress(){
 const total=state.rows.length,n=state.rows.filter(r=>r.done).length;
 $('progress').textContent=n+' de '+total+' copiados';
 $('meter').style.width=(total?n*100/total:0)+'%';
 $('reset').disabled=!n;$('copyNext').disabled=total===n;
}
function mark(row,r,i){
 row.classList.toggle('done',r.done);
 row.firstElementChild.textContent=format(i+1);
 const b=row.querySelector('.copy');
 b.innerHTML=icon(r.done?'check':'copy')+(r.done?'Copiado':'Copiar');
 b.title=(r.done?'Volver a copiar':'Copiar')+' subtítulo '+(i+1);
 b.setAttribute('aria-label',b.title);
}
function drawRows(){
 const frag=document.createDocumentFragment();
 state.rows.forEach((r,i)=>{
 const row=document.createElement('div');row.className='row';row.dataset.index=i;
 row.innerHTML='<span class="num"></span><div class="rowtext"><span tabindex="0" role="button" title="Editar texto"></span><small></small></div><button class="copy"></button><button class="icon more" aria-haspopup="true" aria-label="Más opciones del subtítulo '+(i+1)+'">'+icon('dots')+'</button>';
 row.querySelector('.rowtext span').textContent=r.text;
 row.querySelector('small').textContent=plural(lengthOf(r.text),'carácter','caracteres');
 mark(row,r,i);frag.append(row);
 });
 if(!state.rows.length){
 const div=document.createElement('div');div.className='empty';div.textContent='Pulsa «Generar subtítulos» para ver aquí los textos de tu guion.';frag.append(div);
 }
 $('list').replaceChildren(frag);$('count').textContent=state.rows.length;
 progress();select(state.active,true);
}
function render(){
 pause();$('script').value=state.text;settings();drawRows();sync();
}
function select(index,reveal=false){
 const n=state.rows.length;
 state.active=Math.max(0,Math.min(n-1,index));
 const i=state.active,rows=$('list');
 rows.querySelector('.active')?.classList.remove('active');
 const row=n?rows.children[i]:null;
 row?.classList.add('active');
 if(reveal&&row){
 const a=row.getBoundingClientRect(),b=rows.getBoundingClientRect();
 if(a.bottom>b.bottom)rows.scrollTop+=a.bottom-b.bottom+4;
 else if(a.top<b.top)rows.scrollTop+=a.top-b.top-4;
 }
 $('caption').textContent=state.rows[i]?.text||'';
 const cap=$('caption').parentElement;cap.style.fontSize='';
 let sz=parseFloat(getComputedStyle(cap).fontSize);
 while(cap.scrollHeight>cap.clientHeight+1&&sz>14){cap.style.fontSize=--sz+'px'}
 cap.scrollTop=0;
 $('position').textContent=format(n?i+1:0)+' / '+format(n);
 $('fill').style.width=(n?(i+1)*100/n:0)+'%';
 $('seekInput').max=n;$('seekInput').value=i+1;
 $('prev').disabled=i===0;$('next').disabled=i>=n-1;
 for(const id of ['all','export','play','seekInput'])$(id).disabled=!n;
 save();
}
function pause(){
 playing=false;clearTimeout(timer);$('play').innerHTML=icon('play');
 $('play').title='Reproducir vista previa';$('play').setAttribute('aria-label',$('play').title);
}
function step(){
 const ms=Math.max(1450,wordCount(state.rows[state.active].text)*390);
 timer=setTimeout(()=>{
 if(state.active===state.rows.length-1)return pause();
 select(state.active+1,true);step();
 },ms);
}
$('play').onclick=()=>{
 if(playing)return pause();
 if(state.active===state.rows.length-1)select(0,true);
 playing=true;$('play').innerHTML=icon('pause');$('play').title='Pausar';$('play').setAttribute('aria-label','Pausar');step();
};
$('prev').onclick=()=>{pause();select(state.active-1,true)};
$('next').onclick=()=>{pause();select(state.active+1,true)};
$('seekInput').oninput=e=>{pause();select(+e.target.value-1,true)};
function asText(){return state.rows.map(r=>r.text).join('\n\n')}
$('export').onclick=()=>{
 const url=URL.createObjectURL(new Blob([asText()],{type:'text/plain;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='subtitulos.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
};
function finishCopy(i){
 if(i==null){state.rows.forEach((r,j)=>{r.done=true;mark($('list').children[j],r,j)});toast('Todos los subtítulos copiados')}
 else{
 const r=state.rows[i];r.done=true;mark($('list').children[i],r,i);
 select(i,true);toast('Subtítulo '+format(i+1)+' copiado');
 }
 progress();save();
}
async function copyText(i){
 pause();
 const text=i==null?asText():state.rows[i].text,rows=state.rows;
 const valid=()=>rows===state.rows&&text===(i==null?asText():rows[i]?.text);
 try{await navigator.clipboard.writeText(text)}
 catch{
 const t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;top:0;left:-10000px';document.body.append(t);t.select();
 let ok=false;try{ok=document.execCommand('copy')}catch{}t.remove();
 if(!ok){
 const b=document.createElement('div');b.textContent='Selecciona el texto y cópialo con Ctrl + C o el menú de tu dispositivo.';t.removeAttribute('style');t.readOnly=true;b.append(t);
 modal('Copiar manualmente',b,'Marcar como copiado',()=>{if(valid())finishCopy(i)});t.focus();t.select();return;
 }
 }
 if(valid())finishCopy(i);
}
$('all').onclick=()=>copyText(null);
$('copyNext').onclick=()=>{const i=state.rows.findIndex(r=>!r.done);if(i>=0)copyText(i)};
$('reset').onclick=()=>{remember();state.rows.forEach(r=>r.done=false);state.active=0;pause();drawRows();toast('Marcas de copiado reiniciadas')};
function changeRows(i,remove,...texts){
 remember();state.rows.splice(i,remove,...texts.map(text=>({text,done:false})));state.edited=true;state.active=i;drawRows();sync();
}
function editor(i,split){
 const b=document.createElement('div'),t=document.createElement('textarea'),info=document.createElement('div');
 t.value=state.rows[i].text;t.setAttribute('aria-label','Texto del subtítulo');
 b.textContent=split?'Pon el cursor donde quieres separar el texto.':'Los cambios solo se aplican a este subtítulo.';
 b.append(t,info);info.style.fontSize='.88rem';
 const update=()=>{const pos=t.selectionStart;info.textContent=split? t.value.slice(0,pos).trim()+'  ✂  '+t.value.slice(pos).trim():plural(lengthOf(t.value),'carácter','caracteres')};
 modal((split?'Dividir':'Editar')+' subtítulo '+format(i+1),b,split?'Dividir':'Guardar',()=>{
 if(!t.value.trim()){info.textContent='El texto no puede quedar vacío.';return false}
 if(split){
 const pos=t.selectionStart,left=t.value.slice(0,pos).trim(),right=t.value.slice(pos).trim();
 if(/^[\uDC00-\uDFFF]/.test(right)){info.textContent='Elige otro punto de corte.';return false}
 if(!left||!right){info.textContent='Elige un punto entre el inicio y el final.';return false}
 changeRows(i,1,left,right);
 }else if(t.value.trim()!==state.rows[i].text)changeRows(i,1,t.value.trim());
 });
 t.focus();
 if(split){
 const mid=t.value.length/2;
 let pos=Array.from(t.value).slice(0,Math.floor(lengthOf(t.value)/2)).join('').length;
 const spaces=[...t.value.matchAll(/\s+/g)].map(m=>m.index);
 if(spaces.length)pos=spaces.reduce((a,b)=>Math.abs(a-mid)<Math.abs(b-mid)?a:b);
 t.setSelectionRange(pos,pos);
 }else t.setSelectionRange(t.value.length,t.value.length);
 t.oninput=t.onkeyup=t.onclick=t.onselect=update;update();
 t.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter')$('dialogActions').lastChild.click()};
}
const menu=$('menu');
function openMenu(i,button){
 const toggle=!menu.hidden&&menuAt===i;menu.hidden=true;if(toggle)return;
 menuAt=i;menu.querySelector('[data-act="join"]').disabled=i===state.rows.length-1;
 menu.querySelector('[data-act="split"]').disabled=lengthOf(state.rows[i].text)<2;
 menu.hidden=false;
 const r=button.getBoundingClientRect();
 menu.style.left=Math.max(5,r.right-menu.offsetWidth)+'px';
 menu.style.top=(r.bottom+menu.offsetHeight>innerHeight-10?r.top-menu.offsetHeight:r.bottom)+'px';
 menu.firstElementChild.focus({preventScroll:true});
}
menu.onclick=e=>{
 const action=e.target.closest('button')?.dataset.act;
 if(!action)return;menu.hidden=true;
 const i=menuAt;
 if(action==='edit'||action==='split')editor(i,action==='split');
 if(action==='join')changeRows(i,2,state.rows[i].text+' '+state.rows[i+1].text);
 if(action==='delete'){changeRows(i,1);toast('Subtítulo eliminado. Puedes deshacer el cambio.')}
};
$('list').onclick=e=>{
 const row=e.target.closest('.row');if(!row)return;
 const i=+row.dataset.index;pause();select(i);
 if(e.target.closest('.copy'))copyText(i);
 else if(e.target.closest('.more'))openMenu(i,e.target.closest('.more'));
 else if(e.target.closest('.rowtext span'))editor(i,false);
};
$('list').onkeydown=e=>{if(e.target.matches('[role=button]')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.target.click()}};
document.addEventListener('click',e=>{if(!e.target.closest('#menu,.more'))menu.hidden=true});
document.addEventListener('scroll',()=>menu.hidden=true,true);
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')menu.hidden=true;
 if(!$('dialog').open&&(e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();$('generate').click()}
});
render();
$('scene').onclick=()=>{
 const on=$('preview').classList.toggle('scenic');
 $('scene').setAttribute('aria-pressed',String(on));
 $('scene').title=on?'Usar fondo negro':'Mostrar paisaje';
 $('scene').setAttribute('aria-label',$('scene').title);
 select(state.active);
};
new ResizeObserver(()=>{menu.hidden=true}).observe($("preview"));

</script>
<script>
document.getElementById("exit").onclick=()=>parent.postMessage("library",location.origin);
</script></body></html>
