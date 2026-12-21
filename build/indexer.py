"""Index of raw deflate members of the Windows ZIP for HTTP Range downloads."""
import hashlib, json, struct, zipfile
from pathlib import Path

def digest(f):
    with f.open('rb') as data:
        return hashlib.file_digest(data,'sha256').hexdigest()

def make_index(app,archive,version,repo):
    entries=[]
    with zipfile.ZipFile(archive) as z,archive.open('rb') as raw:
        for f in z.infolist():
            assert f.compress_type == zipfile.ZIP_DEFLATED
            rel=Path(f.filename).relative_to(app.name).as_posix()
            raw.seek(f.header_offset+26)
            name,extra=struct.unpack('<HH',raw.read(4))
            entries.append(dict(path=rel,offset=f.header_offset+30+name+extra,
                packed=f.compress_size,size=f.file_size,hash=digest(app/rel)))
    index=dict(version=version,repository=repo,archive=digest(archive),files=entries)
    archive.with_name('Hub-indice.json').write_text(json.dumps(index,separators=(',',':')),encoding='utf8')
