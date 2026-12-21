'use strict'
const {app, BrowserWindow, Menu, screen, session, nativeTheme, dialog} = require('electron')
const path = require('node:path')
const title = 'Cuatro Peso Hub'
const start = process.env.CUATRO_PESO_START || ''
delete process.env.CUATRO_PESO_START
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-zA-Z0-9_-]{24,64}$/.test(start)) {
  app.exit(0)
  return
}
const origin = new URL(start).origin
let win
app.setName(title)
app.setAppUserModelId('CuatroPeso.Hub')
app.setPath('userData',path.join(app.getPath('appData'), 'Cuatro Peso Hub', 'Interfaz'))
app.enableSandbox()
app.on('window-all-closed',()=>app.quit())
app.whenReady().then(async()=>{
  Menu.setApplicationMenu(null)
  nativeTheme.themeSource='dark'
  const {width,height} = screen.getPrimaryDisplay().workAreaSize
  const ses=session.fromPartition('cuatro-peso')
  ses.setPermissionRequestHandler((_wc,permission,callback)=>callback(permission==='clipboard-sanitized-write'||permission==='fullscreen'))
  ses.setPermissionCheckHandler((_wc,p)=>p==='clipboard-sanitized-write'||p==='fullscreen')
  ses.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','file://*/*']},(details,cb)=>{
    cb({cancel:new URL(details.url).origin!==origin})
  })
  ses.on('will-download',(_event,item)=>{
    item.setSaveDialogOptions({title:'Guardar archivo',defaultPath:path.join(app.getPath('downloads'),path.basename(item.getFilename()))})
  })
  win = new BrowserWindow({
    title, show:false, backgroundColor:'#0e0f15',
    width:Math.min(1290,Math.floor(width*0.96)),height:Math.min(850,Math.floor(height*0.96)),
    minWidth:720,minHeight:480, center:true,
    icon:path.resolve(__dirname,'../../../codigo/ui/logo.ico'),
    webPreferences:{session:ses,nodeIntegration:false,contextIsolation:true,sandbox:true,
      webSecurity:true,webviewTag:false,devTools:false,backgroundThrottling:false}
  })
  const wc=win.webContents
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  wc.on('will-navigate',ev=>ev.preventDefault())
  wc.on('will-frame-navigate',(ev,details)=>{
    if(details?.url && new URL(details.url).origin!==origin)ev.preventDefault()
  })
  win.on('closed',()=>{win=null})
  await win.loadURL(start)
  if(win) win.show()
}).catch(()=>{
  dialog.showErrorBox(title,'No se pudo abrir la interfaz. Extrae todo el ZIP en una carpeta nueva y vuelve a iniciar el Hub.')
  app.exit(0)
})
