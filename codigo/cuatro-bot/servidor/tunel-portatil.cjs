"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");

function locate(env, root) {
  const dirs = [env.ProgramFiles, env["ProgramFiles(x86)"], env.ProgramW6432]
    .filter(Boolean).map(dir => path.join(dir, "cloudflared"));
  if (env.LOCALAPPDATA) dirs.push(path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"));
  dirs.unshift(path.dirname(process.execPath));
  dirs.push(root, ...(env.PATH || "").split(path.delimiter).map(v => v.replace(/^"|"$/g, "")));
  for (const dir of new Set(dirs)) {
    if (!path.isAbsolute(dir)) continue;
    for (const name of ["cloudflared.exe", "cloudflared-windows-amd64.exe"]) {
      const file = path.join(dir, name);
      if (fs.statSync(file, {throwIfNoEntry:false})?.isFile()) return file;
    }
  }
}

if (require.main === module) {
  const file = locate(process.env, path.resolve(__dirname, ".."));
  if (!file) process.exit(1);
  if (process.argv[2] === "--check") {
    const result = spawnSync(file, ["--version"], {stdio:"inherit", timeout:10000});
    process.exitCode = result.status ?? 1;
  } else if (process.argv[2] === "--start") {
    const result = spawnSync(file, ["tunnel", "--url", "http://127.0.0.1:3817"], {stdio:"inherit"});
    if (result.error) console.error(result.error.message);
    process.exitCode = result.status ?? 1;
  } else process.exitCode = 1;
}
module.exports = {locate};
