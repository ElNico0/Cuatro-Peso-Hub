import {readFileSync, writeFileSync} from 'node:fs'
import {NtExecutable, NtExecutableResource, Resource, Data} from 'resedit'
const [source, output, version] = process.argv.slice(2)
const name = 'Cuatro Peso Hub'
const exe = NtExecutable.from(readFileSync(source))
const res = NtExecutableResource.from(exe)
const icon = Data.IconFile.from(readFileSync(new URL('../codigo/ui/logo.ico',import.meta.url)))
Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, icon.icons.map(x=>x.data))
const info = Resource.VersionInfo.create({
  lang:1033, fixedInfo:{fileOS:0x40004,fileType:1,fileFlagsMask:63},
  strings:[{lang:1033, codepage:1200, values:{
    FileDescription:name, ProductName:name, InternalName:name,
    OriginalFilename:name+'.exe', CompanyName:'Cuatro Peso'
  }}]
})
info.setFileVersion(version+'.0',1033)
info.setProductVersion(version+'.0',1033)
info.outputToResourceEntries(res.entries)
res.outputResource(exe)
writeFileSync(output,new Uint8Array(exe.generate()))
