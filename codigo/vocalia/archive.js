'use strict'
// UTF-8, stored entries. Use immutable Blobs to avoid a second full copy of the project.
class TrackArchive{
 constructor(){
  this.files=[];this.directory=[];this.offset=0
  this.crc=Uint32Array.from({length:256},(_,n)=>{
   for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)
   return n
  })
 }
 async add(name,blob){
  const label=new TextEncoder().encode(name)
  if(this.offset+blob.size+label.length+30>=0xffffffff)throw Error('ZIP demasiado grande')
  let crc=-1
  for(let pos=0;pos<blob.size;pos+=1048576){
   const bytes=new Uint8Array(await blob.slice(pos,pos+1048576).arrayBuffer())
   for(let i=0;i<bytes.length;i++)crc=(crc>>>8)^this.crc[(crc^bytes[i])&255]
  }
  const local=new DataView(new ArrayBuffer(30)),central=new DataView(new ArrayBuffer(46))
  local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);local.setUint16(6,2048,true)
  const now=new Date()
  local.setUint16(10,(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1),true)
  local.setUint16(12,((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),true)
  local.setUint32(14,~crc,true);local.setUint32(18,blob.size,true);local.setUint32(22,blob.size,true)
  local.setUint16(26,label.length,true)
  central.setUint32(0,0x02014b50,true);central.setUint16(4,20,true)
  new Uint8Array(central.buffer).set(new Uint8Array(local.buffer,4),6)
  central.setUint32(42,this.offset,true)
  this.directory.push(central,label);this.files.push(local,label,blob)
  this.offset+=30+label.length+blob.size
 }
 finish(){
  const end=new DataView(new ArrayBuffer(22)),count=this.directory.length/2,dir=new Blob(this.directory)
  if(count>65535||this.offset+dir.size+22>=0xffffffff)throw Error('ZIP demasiado grande')
  end.setUint32(0,0x06054b50,true);end.setUint16(8,count,true);end.setUint16(10,count,true)
  end.setUint32(12,dir.size,true);end.setUint32(16,this.offset,true)
  return new Blob([...this.files,dir,end],{type:'application/zip'})
 }
}
