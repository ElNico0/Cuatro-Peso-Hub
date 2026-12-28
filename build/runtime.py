"""Assemble a fixed Windows x64 bot runtime. No npm lifecycle scripts or user credentials."""
from pathlib import Path
import hashlib, os, shutil, subprocess, zipfile
def runtime(app, get):
    out=app/'codigo/runtime'
    out.mkdir()
    # npm checks host OS for direct packages even during a cross build.
    deps=Path('build/bot')
    subprocess.run(['npm.cmd' if os.name=='nt' else 'npm','ci','--ignore-scripts','--no-audit','--no-fund','--omit=optional','--force'],cwd=deps,check=True)
    mods=deps/'node_modules'
    node=mods/'node-win-x64/bin/node.exe'
    if hashlib.file_digest(node.open('rb'),'sha256').hexdigest()!='48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e':
        raise ValueError('Node.js no coincide con SHASUMS256 de Windows x64.')
    shutil.copyfile(node,out/'node.exe')
    for name,sha,url in [
        ('cloudflared.exe','6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264','https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe'),
        ('node-license.txt','0d3371e921ea91519c5fb046f169eb2fb3ac3a9cee53d06a7e87604425dc491b','https://raw.githubusercontent.com/nodejs/node/v24.24.0/LICENSE'),
        ('cloudflare-license.txt','58d1e17ffe5109a7ae296caafcadfdbe6a7d176f0bc4ab01e12a689b0499d8bd','https://raw.githubusercontent.com/cloudflare/cloudflared/2026.12.2/LICENSE')]:
        shutil.copyfile(get(name,sha,url),out/name)
    files={}
    for f in sorted(mods.rglob('*')):
        rel=f.relative_to(mods)
        if not f.is_file() or f.is_symlink() or rel.parts[0] in ['node-win-x64','.bin','@types','undici-types','.package-lock.json']:continue
        if rel.parts[0]=='hls.js' and not f.name.lower().startswith('license'):continue
        if f.name.endswith(('.map','.ts','.mts','.cts')):continue
        if f.name.endswith('.node') and f.name!='davey.win32-x64-msvc.node':raise ValueError(f.name)
        files['node_modules/'+rel.as_posix()]=f
    for dep in ['discord.js','@discordjs/voice','opusscript','libsodium-wrappers','yt-dlp-exec','@snazzah/davey','@snazzah/davey-win32-x64-msvc']:
        assert 'node_modules/'+dep+'/package.json' in files
    assert 'node_modules/@snazzah/davey-win32-x64-msvc/davey.win32-x64-msvc.node' in files
    files['cine/web/vendor.js']=(mods/'hls.js/dist/hls.min.js').read_bytes()+b'\nwindow.Cinema={Hls:window.Hls};\n'
    with zipfile.ZipFile(out/'discord.zip','w') as archive:
        for key,value in sorted(files.items()):
            info=zipfile.ZipInfo(key)
            archive.writestr(info,value if isinstance(value,bytes) else value.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=6)
    shutil.copyfile(deps/'package-lock.json',out/'dependencias.json')
