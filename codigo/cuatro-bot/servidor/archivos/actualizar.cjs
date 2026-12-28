"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {createHash} = require("node:crypto");
const {checkPort} = require("./iniciar.cjs");

const files = {
  "servidor.cjs": [
    "b1f3156303d61f64e21401c38651127141a73f0c5e5b7a491a3cb2fbe7242e8e",
    "95fcc2eb80e39634d0a1eff5402ecbc790c906b92f95d12b106ed86ad6392613",
    "abea6be91d16a96278bc83ed25281f819fe075e610db9f8b84d3f8dc9977a73a",
    "e91fdd9876a5024a981cdf45014c0c9ca56858632ed2249f2d026f25460dadf5",
    "317e757c419c65779c3d5058b94876fbb278140dbb944abf02a89d63a048a4f6"
  ],
  "sala.cjs": [
    "ed59f18aa45c7400244ec888dd2a1ecbef8e9be38eb99fb6c2cb83ae7577e13a",
    "2a954c187f41216bc2c2872f192685ce32f97e2d2746c97c09078ac64d81dde7"
  ],
  "web/app.js": [
    "6585334ada9f60b68d686a5ca0907902f5f43804377e5d3ed9e954a079999303",
    "d17716c33b947bd18bb056f4010950fde819bcfc195ad9101768520b9f042a2e",
    "5a7a24b9d540f19a62d22a385ff652121a07ab19829fbf280e07d94e4cd5a5b3",
    "fe9e6caf74404fe6e71c87a4bc86190f7c59a3323f2b20acac1cd42360645d18"
  ],
  "pruebas.cjs": [
    "fbb4382324087f1188d824f8f12bd3652b28e3fc61bbb54c356755ee2246b1bc",
    "2e9133d2ee7bed399b3dccad5b7049a27772ca94fa5ccf186a3561b6a7f73468",
    "a797e9b4db29de745e1d78aea0ade4ebb999f0fc8a6c12bca51f94d19a87e6d5"
  ],
  ".gitignore": [
    "dea38346b99c927f7b56b50fc117fdcd941e4cdc82981822b2780e182154778e",
    "857a79b634316f472f5149b3b5ca06bf386cfd5381ae85a74c8d890523d99988"
  ],
  "nube.cjs": [
    "e6c8285066d9c7481224e9100146e03deec3fdaf6180c597a1f92e6d54a159f6"
  ],
  "gestionar.cjs": [
    "bc1e321ea6ddeaea60f93fa5bc9f92edb83a655ad0d5e9782abd136783e9619f"
  ],
  "web/index.html": [
    "ae8e3ce90a11f9f554b6635f94d923a834628a0112c8d3c6ad305285113304b2",
    "082381c5f06f9ee0aa201d197d2ae179b09564208fc66e8f2f184dd5e1375b1b"
  ],
  "web/cine.css": [
    "eb43273ff67dd672b194fc3058ae31bba378e5aba236b071b4f1d43e9617198d",
    "2cca64dbaff775da7f04bac8410e7cc2f063c5394ad2e12a425f077babb38620"
  ],
  "web/inter.woff2": [],
  "web/logo.webp": [],
  "audio.cjs": [],
  "central.cjs": []
};
function plan(root) {
  for (const name of ["index.js","cine/config.local.json","cine/sala.cjs","cine/web/vendor.js","motor/preparar.cjs","cine/iniciar.cjs"]) {
    if (!fs.existsSync(path.join(root, name))) throw Error("Falta " + name + " en " + root);
  }
  const items = [];
  for (const [name, hash] of Object.entries(files)) {
    const target = path.join(root,"cine",name);
    const old = fs.existsSync(target) ? fs.readFileSync(target) : null;
    const next = fs.readFileSync(path.join(__dirname,name));
    if (old?.equals(next)) continue;
    if (old ? !hash.includes(createHash("sha256").update(old).digest("hex")) : hash.length && !["gestionar.cjs","nube.cjs"].includes(name))
      throw Error("La versión de " + name + " tiene cambios. Se conservaron tus archivos.");
    items.push({name,target,old,next});
  }
  const target = path.join(root, "index.js");
  const old = fs.readFileSync(target);
  const next = Buffer.from(require("../parche-audio.cjs").patch(old.toString("utf8")));
  if (!old.equals(next)) items.push({name:"index.js",target,old,next});
  return items;
}
function replace(file, data) {
  const temp = file + ".temp-" + process.pid;
  fs.writeFileSync(temp,data,{flag:"wx"});
  try { fs.renameSync(temp,file); }
  finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function upgrade(root) {
  const items = plan(root);
  if (!items.length) return;
  const backup = fs.mkdtempSync(path.join(root,"respaldo-cinema-"));
  for (const it of items) {
    if (!it.old || it.name === "index.js") continue;
    const file = path.join(backup,it.name);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,it.old,{flag:"wx"});
  }
  console.log("Respaldo de los módulos anteriores en",backup);
  const done = [];
  try {
    for (const it of items) {
      if (it.old ? !fs.readFileSync(it.target).equals(it.old) : fs.existsSync(it.target)) throw Error("Cambió " + it.name + " durante la actualización.");
      replace(it.target,it.next);
      done.push(it);
    }
  } catch (err) {
    for (const it of done.reverse()) {
      if (it.old) replace(it.target,it.old);
      else if (fs.readFileSync(it.target).equals(it.next)) fs.unlinkSync(it.target);
    }
    throw err;
  }
  console.log("Cinema actualizado. Usa !!cine ayuda en Discord.");
}
async function run() {
  const root = path.resolve(process.env.USERPROFILE,"Documents","Cuatro Peso Bot");
  if (!fs.existsSync(path.join(root,"cine","tunel.cjs")) ||
      !fs.existsSync(path.join(root,"index.js")) ||
      !fs.readFileSync(path.join(root,"index.js"),"utf8").includes('require("./cine/servidor.cjs").instalar(client)'))
    throw Error("Falta Cinema o el bot no corresponde a la versión instalada.");
  await checkPort();
  upgrade(root);
  console.log("Listo. Abre Cuatro Peso Bot desde el Hub.");
}
if (require.main === module) run().catch(e => {
  console.error(e instanceof SyntaxError ? "Revisa la configuración de Cinema." : e.message);
  process.exitCode = 1;
});
module.exports = {plan, upgrade};
