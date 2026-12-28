"use strict";

const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const {createInterface} = require("node:readline/promises");
const {spawnSync} = require("node:child_process");

function parseTunnel(input) {
  const match = /^(?:https:\/\/)?([a-z0-9-]+\.trycloudflare\.com)\/?$/i.exec(input.trim());
  return match ? "https://" + match[1].toLowerCase() : "";
}

async function checkPort() {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", () => reject(Error("El puerto 3817 está ocupado. Cierra el bot anterior con Ctrl+C antes de continuar.")));
    server.listen(3817, "127.0.0.1", () => server.close(resolve));
  });
}

async function start(root) {
  await checkPort();
  const config = JSON.parse(fs.readFileSync(path.join(root, "cine", "config.local.json"), "utf8").replace(/^\uFEFF/, ""));
  const stable = config.url && /^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(config.url) && !parseTunnel(config.url);
  const prompt = createInterface({input:process.stdin, output:process.stdout});
  let url;
  try {
    console.log("Abre TUNEL-DE-PRUEBA.cmd si aún no está activo. Deja su ventana abierta.");
    console.log("Pega únicamente la dirección HTTPS de tu túnel actual. No pegues datos de Discord.");
    if (stable) console.log("También puedes pulsar Enter para usar el dominio fijo de tu configuración.");
    while (!url) {
      const answer = (await prompt.question("URL de Cloudflare > ")).trim();
      url = !answer && stable ? config.url : parseTunnel(answer);
      if (!url) console.log("Se necesita tu URL completa de https://...trycloudflare.com");
    }
  } finally {
    prompt.close();
  }
  const child = spawnSync(process.execPath, ["index.js"], {
    cwd:root, stdio:"inherit", env:{...process.env, CP_CINE_URL:url}
  });
  if (child.error) throw child.error;
  process.exitCode = child.status ?? 1;
}

if (require.main === module) {
  start(path.resolve(__dirname, "..")).catch(e => {
    console.error(e instanceof SyntaxError ? "Revisa el formato de la configuración local." : e.message);
    process.exitCode = 1;
  });
}
module.exports = {checkPort, start, parseTunnel};
