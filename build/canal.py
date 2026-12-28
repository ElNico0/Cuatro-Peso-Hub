"""One fixed bootstrap release. Publish the index last as the commit marker."""
import hashlib, json, os, re, shutil, subprocess, sys
from pathlib import Path

def version(value):
    if not re.fullmatch(r'v(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})',value):
        raise ValueError("Versión no válida")
    major,minor,patch=map(int,value[1:].split('.'))
    if max(major,minor,patch)>65535: raise ValueError('Cambia la versión base')
    return major,minor,patch

def plan(config,releases):
    base=config['etiquetaBase']
    start=version(base)
    current=next((r for r in releases if r['tag_name']==base),None)
    if current and (current['draft'] or current['prerelease']):
        raise ValueError('La publicación base está en borrador o es preliminar. Revisa Releases.')
    used=[]
    for r in releases:
        for name in [r['tag_name']]+[a['name'] for a in r['assets']]:
            m=re.fullmatch(r'(?:Cuatro-Peso-Hub-|Hub-indice-)?(v[0-9]+\.[0-9]+\.[0-9]+)(?:-Windows-x64.zip|\.json)?',name)
            if m:
                try: used.append(version(m[1]))
                except ValueError: pass
    minimum=version(config.get('versionMinima',base))
    if not current and max(used,default=(-1,))<start and minimum<=start:return base,base
    x,y,z=max([start]+used)
    x,y,z=max(minimum,(x,y,z+1))
    target=f'v{x}.{y}.{z}'
    version(target)
    reuse=config.get('reutilizarRelease') and current and not current.get('immutable') and len(current['assets'])<950
    if reuse and not {'Hub-indice.json',f'Cuatro-Peso-Hub-{base}-Windows-x64.zip'}.issubset({a['name'] for a in current['assets']}):
        raise ValueError('Faltan el ZIP o el índice de arranque. Repara el Release base antes de continuar.')
    return (base if reuse else target),target

def gh(*args):
    return subprocess.check_output(['gh',*args],text=True).strip()

def checksum(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def main():
    repo=os.environ['HUB_REPO']
    if sys.argv[1]=='plan':
        pages=json.loads(gh('api','--paginate','--slurp',f'repos/{repo}/releases?per_page=30'))
        release,tag=plan(json.loads(Path('publicacion.json').read_text()),[r for page in pages for r in page])
        with open(os.environ['GITHUB_ENV'],'a') as env:
            print('HUB_VERSION='+tag[1:],file=env)
            print('HUB_RELEASE='+release,file=env)
        print('Publicación',release,'compilación',tag)
        return
    release=os.environ['HUB_RELEASE']
    tag='v'+os.environ['HUB_VERSION']
    version(tag);version(release)
    folder=Path('dist')
    archive=folder/f'Cuatro-Peso-Hub-{tag}-Windows-x64.zip'
    index=folder/'Hub-indice.json'
    data=json.loads(index.read_bytes())
    sha=checksum(archive)
    if (data['repository'],data['version'],data['archive'])!=(repo,tag[1:],sha):
        raise ValueError('El índice no coincide con la compilación.')
    sha_commit=os.environ['GITHUB_SHA']
    if gh('api','repos/'+repo+'/commits/main','--jq','.sha')!=sha_commit:
        raise ValueError('La rama main ya avanzó. Se publicará la ejecución más reciente.')
    if tag==release:
        gh('release','create',release,str(archive),str(index),'--repo',repo,'--target',sha_commit,'--latest',
           '--title','Cuatro Peso Hub · '+tag,
           '--notes','Windows x64. Usa el ZIP de Windows con el número más alto que tenga su índice. Conserva los índices para las actualizaciones. Código base '+sha_commit+'.')
    else:
        index=folder/f'Hub-indice-{tag}.json'
        shutil.copyfile(folder/'Hub-indice.json',index)
        gh('release','upload',release,str(archive),'--repo',repo)
        gh('release','upload',release,str(index),'--repo',repo)
        gh('release','edit',release,'--repo',repo,'--latest','--title','Cuatro Peso Hub · '+tag)
    info=json.loads(gh('api',f'repos/{repo}/releases/tags/{release}'))
    for f in (archive,index):
        if not any(a['name']==f.name and a['state']=='uploaded' and a['digest']=='sha256:'+checksum(f) for a in info['assets']):
            raise ValueError('No se pudo verificar '+f.name)
    print('Publicación verificada',tag,sha_commit)

if __name__=='__main__':main()
