"""Produce the public Windows x64 release from a clean checkout."""
import hashlib, json, os, re, shutil, subprocess, tempfile, zipfile
from pathlib import Path
from indexer import digest,make_index
root = Path(__file__).resolve().parents[1]
os.chdir(root)
version = os.getenv('HUB_VERSION','1.2.2')
repo = os.getenv('HUB_REPO','ElNico0/Cuatro-Peso-Hub')
if not re.fullmatch(r'\d+\.\d+\.\d+',version) or max(map(int,version.split('.'))) > 65535:
    raise ValueError('Versión no válida')
if repo and not re.fullmatch(r'[a-zA-Z0-9-]+/[a-zA-Z0-9_.-]+',repo):
    raise ValueError('Repositorio no válido')
cache = Path(os.getenv('HUB_CACHE','.cache')).resolve()
cache.mkdir(exist_ok=True)
dist = root/'dist'
dist.mkdir(exist_ok=True)
def get(name,sha,url):
    f=cache/name
    if not f.exists():
        subprocess.run(['curl','--fail','--location','--retry','3','--proto','=https','-o',str(f),url],check=True)
    with f.open('rb') as data:
        if hashlib.file_digest(data,'sha256').hexdigest()!=sha:
            raise ValueError('SHA-256 incorrecto. Revisa o borra '+str(f))
    return f

def brand(src,dst,stamp=version):
    subprocess.run(['node','build/brand.mjs',src,dst,stamp],check=True)
def run(*args,**options):
    subprocess.run(args,cwd='codigo',check=True,**options)

# Do not ship a developer's local Discord installation or credentials.
bot = root/'codigo/cuatro-bot'
approved = {'servidor/cliente-portatil.cjs','servidor/tunel-portatil.cjs','servidor/turno.cjs','servidor/listas.cjs','servidor/drive.cjs','servidor/monitor.cjs','servidor/controles.cjs','grupo.json','INICIAR-GRUPO.cmd','servidor/gestion.cjs','servidor/arranque.cjs','Inter.txt','app.json','cover.png','index.html','panel.css','panel.js'}
approved.update(line.split('cuatro-bot/',1)[1] for line in (root/'codigo/main.go').read_text(encoding='utf8').splitlines() if line.startswith('//go:embed cuatro-bot/servidor/'))
for file in bot.rglob('*'):
    if file.is_symlink() or (file.is_file() and file.relative_to(bot).as_posix() not in approved):
        raise ValueError('Revisa el archivo adicional del bot antes de publicar '+file.name)
group=json.loads((bot/'grupo.json').read_bytes())
if set(group)!={'url'} or not re.fullmatch(r'(?:https://[A-Za-z0-9.-]+)?',group['url']):
    raise ValueError('El archivo grupo.json solo admite el origen HTTPS público sin rutas ni claves.')
if (root/'apps/cuatro-bot').exists():
    raise ValueError('Usa el código fuente limpio sin el complemento anterior en apps/cuatro-bot.')
run('go','test','-mod=vendor','-buildvcs=false','./...')
electron = get('electron.zip','995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3',
    'https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-win32-x64.zip')
tools={}
for line in Path('apps/melodia/licencias/Componentes.txt').read_text(encoding='utf-8').splitlines():
    if ' sha256:' in line:
        name,hashval,url=line.split()
        tools[name]=get(name,hashval[7:],url)
with tempfile.TemporaryDirectory(dir=dist) as d:
    temp=Path(d)
    app=temp/'Cuatro Peso Hub'
    app.mkdir()
    for folder in ['codigo','apps','motor/resources/app']:
        shutil.copytree(folder,app/folder,ignore=shutil.ignore_patterns('*.exe','*.tmp','*.log','__pycache__','.git','node_modules'))
    label='1.0' if version=='1.0.0' else version
    (app/'LEEME.txt').write_text(Path('LEEME.txt').read_text(encoding='utf8').replace('HUB v1.0','HUB v'+label,1).replace('ElNico0/Cuatro-Peso-Hub',repo),encoding='utf8')
    media=app/'apps/melodia/bin'
    media.mkdir(exist_ok=True)
    shutil.copy(tools['yt-dlp.exe'],media)
    for archive,files in [('deno.zip',['deno.exe']),('ffmpeg.zip',['ffmpeg.exe','ffprobe.exe'])]:
        with zipfile.ZipFile(tools[archive]) as z:
            for f in files:
                [member]=[n for n in z.namelist() if Path(n).name==f]
                with z.open(member) as src,(media/f).open('wb') as dst:
                    shutil.copyfileobj(src,dst)
    from runtime import runtime
    runtime(app,get)
    motor=app/'motor'
    with zipfile.ZipFile(electron) as z:
        for n in z.namelist():
            if n!='resources/default_app.asar': z.extract(n,motor)
    (motor/'electron_wer.dll').rename(motor/'Cuatro Peso Hub_wer.dll')
    # Preserve the exact resources shipped in v1.0.1 until the engine changes.
    brand(motor/'electron.exe',motor/'Cuatro Peso Hub.exe','1.0.1')
    (motor/'electron.exe').unlink()
    pkg=motor/'resources/app/package.json'
    pkg.write_text(json.dumps(dict(json.loads(pkg.read_bytes()),version=version),indent=2)+'\n',encoding='utf8')
    flags='-H=windowsgui -s -w -X main.hubVersion='+version
    if repo: flags+=' -X main.hubRepository='+repo
    run('go','build','-buildvcs=false','-mod=vendor','-trimpath','-ldflags',flags,'-o',temp/'hub.exe','.',
        env=dict(os.environ,GOOS='windows',GOARCH='amd64',CGO_ENABLED='0'))
    brand(temp/'hub.exe',app/'Cuatro Peso Hub.exe')
    inventory={p.relative_to(app).as_posix():digest(p) for p in sorted(app.rglob('*')) if p.is_file()}
    (app/'release.json').write_text(json.dumps(dict(version=version,repository=repo,inventory=inventory)),encoding='utf8')
    target=dist/f'Cuatro-Peso-Hub-v{version}-Windows-x64.zip'
    with zipfile.ZipFile(target,'w',zipfile.ZIP_DEFLATED,compresslevel=5) as z:
        for path in sorted(app.rglob('*')):
            if path.is_file():z.write(path,path.relative_to(temp))
    with zipfile.ZipFile(target) as z:
        if z.testzip():raise ValueError('ZIP dañado')
    make_index(app,target,version,repo)
    run('go','test','-mod=vendor','-buildvcs=false','-count=1','-run','^TestRealRelease$','.',
        env=dict(os.environ,HUB_TEST_ZIP=str(target),HUB_TEST_TAG='v'+version,HUB_TEST_REPO=repo))
    print(target)
