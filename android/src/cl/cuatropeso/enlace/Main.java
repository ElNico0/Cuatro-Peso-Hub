package cl.cuatropeso.enlace;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.*;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class Main extends Skin {
    static final int CAMERA=11,SCAN=12,SHARE=13,UPLOAD=14,SAVE=15,NOTIFY=16;
    final ExecutorService net=Executors.newSingleThreadExecutor(),files=Executors.newSingleThreadExecutor();
    final Handler ui=new Handler(Looper.getMainLooper());
    LinearLayout page,home,pending,work,items;
    TextView state,pin,msg,progress,quota;
    Button share,up,scan,openDesktop;
    TextView desktopNote;
    Link link;
    boolean sending,dead;
    String lastList="",selected;
    long lastOK;
    final Runnable tick=()->poll();
    LinearLayout screen,out,rateBar;
    TextView quality,mode,stateInfo,help;
    Button tabScreen,tabFiles,fast,normal,compat,remote;
    int target=60,shown=-1;
    boolean filesPage,requestedControl;
    Link requestedLink;
    void message(String s){msg.setText(s);show(msg,!s.isEmpty());}
    @Override public void onCreate(Bundle saved){
        super.onCreate(saved);
        getWindow().setStatusBarColor(DARK);getWindow().setNavigationBarColor(DARK);
        ScrollView scroll=new ScrollView(this);scroll.setFillViewport(true);
        scroll.setBackground(paint(0,0,0xff14263f,DARK,0xff101325));
        page=column();scroll.addView(page);
        // Android 13 can consume system insets in the decor view, before
        // ScrollView is notified. Always provide a safe layout in that case.
        int margin=Math.max(dp(17),(getResources().getDisplayMetrics().widthPixels-dp(520))/2);
        page.setPadding(margin,dp(20),margin,dp(24));
        scroll.setOnApplyWindowInsetsListener((v,insets)->{
            int gap=Math.max(dp(17),(v.getWidth()-dp(520))/2);
            page.setPadding(gap+insets.getSystemWindowInsetLeft(),dp(20)+insets.getSystemWindowInsetTop(),
                gap+insets.getSystemWindowInsetRight(),dp(24)+insets.getSystemWindowInsetBottom());return insets;
        });
        scroll.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{if(r-l!=or-ol)v.requestApplyInsets();});
        LinearLayout top=row(page,3);
        ImageView logo=new ImageView(this);logo.setImageResource(getApplicationInfo().icon);
        logo.setScaleType(ImageView.ScaleType.CENTER_CROP);logo.setBackground(flat(16,PANEL));logo.setClipToOutline(true);top.addView(logo,dp(52),dp(52));
        LinearLayout title=column();add(title,label("CUATRO PESO",11,ICE),0);add(title,label("Enlace",27,TEXT),1);weight(top,title,12,1);
        TextView version=label("v1.2.0",12,ICE);version.setPadding(dp(10),dp(6),dp(10),dp(6));version.setBackground(flat(10,0xff213451));top.addView(version);
        LinearLayout line=row(page,18);line.setBackground(paint(14,0xff293b50,0xff15283c,0xff182134));line.setPadding(dp(12),dp(11),dp(12),dp(11));
        state=label("",14,CYAN);weight(line,state,0,1);
        stateInfo=label("",13,SUB);line.addView(stateInfo);
        msg=text(page,"",14,0xffffc29a);message("");
        home=column();add(page,home,0);
        LinearLayout hero=card(home,true);
        TextView badge=text(hero,"ANDROID   /   WINDOWS",11,ICE);iconLabel(badge,"monitor",ICE);
        text(hero,"Conecta tu teléfono",25,TEXT);
        text(hero,"Usa tu teléfono como segundo monitor, comparte su pantalla o envía archivos por Wi-Fi.",15,SUB);
        scan=button(hero,"Escanear QR",BLUE,this::camera);
        LinearLayout steps=card(home,false);text(steps,"Antes de escanear",18,TEXT);
        step(steps,"1","Conecta ambos equipos a la misma red privada.");
        step(steps,"2","En Windows abre Enlace en el Hub y pulsa Generar QR.");
        step(steps,"3","Compara los seis dígitos y acepta la conexión en tu PC.");
        text(home,"Tú eliges cuándo compartir la pantalla y qué archivos enviar.",13,SUB);
        pending=card(page,true);text(pending,"VINCULACIÓN",11,ICE);text(pending,"Confirma en Windows",23,TEXT);
        text(pending,"Acepta solo si ves este mismo código en tu PC.",15,SUB);
        pin=text(pending,"",34,CYAN);pin.setGravity(Gravity.CENTER);pin.setLetterSpacing(.12f);
        pin.setBackground(flat(15,0xff0b1727));pin.setPadding(0,dp(18),0,dp(18));
        button(pending,"Cancelar",MUTED,()->disconnect(""));
        work=column();add(page,work,0);
        LinearLayout tabs=strip(work);
        tabScreen=segment(tabs,"Pantalla",()->choosePage(false),1);
        tabFiles=segment(tabs,"Archivos",()->choosePage(true),1);
        screen=column();add(work,screen,0);
        LinearLayout stream=card(screen,true);
        mode=text(stream,"",11,CYAN);iconLabel(mode,"monitor",CYAN);
        text(stream,"Pantalla en vivo",24,TEXT);
        rateBar=strip(stream);
        fast=segment(rateBar,"60 FPS",()->setRate(60),1);
        normal=segment(rateBar,"30 FPS",()->setRate(30),1);
        compat=segment(rateBar,"Compatible",()->setRate(0),1.45f);
        quality=text(stream,"",14,SUB);
        share=button(stream,"Compartir pantalla",BLUE,()->{
            if(Cast.running){Cast.revoke();stopService(new Intent(this,Cast.class));display();}
            else begin(false);
        });
        if(Touch.INCLUDED)remote=button(stream,"Compartir con control",MUTED,this::control);
        help=text(screen,"",13,SUB);
        LinearLayout desktop=card(screen,false);
        feature(desktop,"monitor","Segundo monitor","Windows → Android");
        desktopNote=text(desktop,"",14,SUB);
        openDesktop=button(desktop,"Ver escritorio extendido",BLUE,()->{
            if(link==null||!link.ready||link.monitorId.isEmpty()||Cast.running)return;
            startActivity(new Intent(this,Monitor.class).putExtra("id",link.monitorId));
        });
        out=column();add(work,out,0);
        LinearLayout send=card(out,true);
        feature(send,"audio_lines","Archivos y música","Hasta 10 GiB por archivo");
        quota=text(send,"",13,SUB);
        up=button(send,"Enviar al PC",BLUE,()->{
            if(!sending)startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true),UPLOAD);
        });
        progress=text(send,"",14,CYAN);
        LinearLayout inbox=card(out,false);
        TextView received=text(inbox,"Desde Windows",18,TEXT);iconLabel(received,"folder_open",ICE);
        items=column();add(inbox,items,3);
        text(out,"Guarda tus archivos antes de desconectar. Las copias temporales se borran al cerrar la sesión.",13,SUB);
        Button leave=button(work,"Desconectar",0xff272331,()->disconnect(""));leave.setTextColor(0xffffaabb);
        setContentView(scroll);
        link=Link.current;display();
        if(link!=null){lastOK=SystemClock.elapsedRealtime();poll();}
    }
    void choosePage(boolean showFiles){
        if(filesPage==showFiles)return;
        filesPage=showFiles;display();enter(filesPage?out:screen);
    }
    void setRate(int fps){
        if(Cast.running)return;
        target=fps;display();
    }
    @Override protected void onResume(){
        super.onResume();
        if(work!=null)display();
    }
    void display(){
        boolean paired=link!=null&&link.ready;
        show(home,link==null);show(pending,link!=null&&!paired);show(work,paired);
        int phase=paired?2:link==null?0:1;
        if(phase!=shown){enter(paired?work:link==null?home:pending);shown=phase;}
        boolean live=Cast.running,enabled=Cast.controlling();
        state.setText(paired?live?enabled?"●  Control activo":"●  En vivo":"●  Conectado":"●  "+(link==null?"Sin conexión":"Verificando"));
        state.setTextColor(paired?CYAN:ICE);
        stateInfo.setText(paired?Uri.parse(link.endpoint).getHost():"Wi-Fi local");
        scan.setEnabled(true);
        if(link!=null)pin.setText(link.code);
        if(!paired)return;
        show(screen,!filesPage);show(out,filesPage);
        select(tabScreen,!filesPage);select(tabFiles,filesPage);
        boolean invited=!link.monitorId.isEmpty();
        desktopNote.setText(!link.monitorAvailable?"Actualiza Cuatro Peso Hub a v1.0.10 para usar esta función.":
            live?"Detén primero la transmisión al PC.":
            invited?"El PC está listo. Gira el teléfono y mueve las ventanas con el ratón de Windows.":
            "En el Hub, abre Segundo monitor, elige una pantalla extendida y pulsa Compartir con Android.");
        show(openDesktop,invited&&!live);
        share.setEnabled(!invited||live);
        if(remote!=null)remote.setEnabled(!invited||live);
        boolean video=link.video;
        int rate=video?target:0;
        show(rateBar,!live&&video);select(fast,rate==60);select(normal,rate==30);select(compat,rate==0);
        mode.setText(live?enabled?"CONTROL ACTIVO":"SOLO VISTA":"TRANSMISIÓN");
        quality.setText(live?Cast.details:!video?"Actualiza el Hub a la versión 1.0.8 para usar video y control.":
            rate==60?"Hasta 60 FPS. La fluidez depende del teléfono y de la red.":
            rate==30?"Hasta 30 FPS. Reduce el consumo de batería y de red.":
            "Modo clásico de hasta 10 FPS. Solo permite ver la pantalla.");
        share.setText(live?"Detener transmisión":"Compartir pantalla");style(share,live?RED:BLUE);
        if(Touch.INCLUDED){show(remote,live?enabled:rate!=0);remote.setText(live?"Quitar control":"Compartir con control");}
        help.setText(!Touch.INCLUDED?"Edición Solo vista. Compartes la imagen y puedes enviar archivos. El PC no puede tocar ni deslizar en el teléfono.":live?enabled?"Tu PC puede tocar y deslizar. Quitar control mantiene el video. También puedes detener todo desde la notificación.":
            "Tu pantalla es visible en el PC. Para cambiar la calidad o el control, detén la transmisión.":
            "Compartir pantalla solo envía la imagen. Las notificaciones pueden verse en Windows. El audio se queda en tu teléfono.");
    }
    void control(){
        if(Cast.running){Cast.revoke();display();return;}
        if(link==null||!link.ready||!link.video||target==0)return;
        if(Touch.INCLUDED)Touch.ask(this);
    }
    void begin(boolean control){
        if(link==null||!link.ready||Cast.running||!link.monitorId.isEmpty())return;
        message("");requestedLink=link;requestedControl=Touch.INCLUDED&&control;
        if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED){
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS},NOTIFY);return;
        }
        share();
    }
    void camera(){
        if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)
            requestPermissions(new String[]{Manifest.permission.CAMERA},CAMERA);
        else startActivityForResult(new Intent(this,Scan.class),SCAN);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] result){
        super.onRequestPermissionsResult(request,permissions,result);
        if(result.length==0||result[0]!=PackageManager.PERMISSION_GRANTED){
            requestedLink=null;
            message(request==CAMERA?"Para escanear el QR, permite usar la cámara.":"Permite las notificaciones para tener el botón Detener mientras compartes pantalla.");return;
        }
        if(request==CAMERA)camera();if(request==NOTIFY)share();
    }
    void share(){
        if(link==null||requestedLink!=link||!link.ready||Cast.running)return;
        NotificationManager nm=getSystemService(NotificationManager.class);
        NotificationChannel channel=nm.getNotificationChannel("screen");
        if(!nm.areNotificationsEnabled()||(channel!=null&&channel.getImportance()==NotificationManager.IMPORTANCE_NONE)){
            requestedLink=null;message("Activa las notificaciones para poder detener la transmisión.");return;
        }
        try{
            MediaProjectionManager manager=getSystemService(MediaProjectionManager.class);
            Intent ask=Build.VERSION.SDK_INT>=34&&requestedControl?
                manager.createScreenCaptureIntent(android.media.projection.MediaProjectionConfig.createConfigForDefaultDisplay()):
                manager.createScreenCaptureIntent();
            startActivityForResult(ask,SHARE);
        }catch(Exception e){requestedLink=null;message("Este dispositivo no pudo iniciar la captura.");}
    }
    void connect(String qr){
        message("");state.setText("Conectando…");scan.setEnabled(false);
        net.execute(()->{
            try{
                Link l=new Link(qr);l.pair();
                ui.post(()->{
                    if(dead){l.close();return;}
                    Link.current=link=l;lastOK=SystemClock.elapsedRealtime();display();poll();
                });
            }catch(Exception e){ui.post(()->{display();message(e instanceof Link.Expired?e.getMessage():"No se pudo conectar. Revisa el QR, la red privada, el firewall de Windows y la hora de ambos equipos.");});}
        });
    }
    void poll(){
        Link l=link;if(l==null||dead)return;
        net.execute(()->{
            try{
                JSONObject data=l.status();
                ui.post(()->{
                    if(dead||l!=link)return;
                    lastOK=SystemClock.elapsedRealtime();l.serverLimit=Math.min(Link.LIMIT,data.optLong("maxFileBytes",1L<<30));
                    l.monitorAvailable=data.optInt("protocol",0)>=3;
                    l.monitorId=data.optString("monitorId","");
                    long remaining=Math.max(0,data.optLong("maxBytes")-data.optLong("reserved"));
                    quota.setText(l.serverLimit<Link.LIMIT?"Con este Hub se admite 1 GiB. Actualiza Windows a v1.0.10.":
                        size(remaining)+" libres de 10 GiB compartidos · "+data.optInt("slotsUsed")+" de "+data.optInt("maxFiles")+" archivos");
                    l.video=data.optInt("protocol",0)>=2;l.avc=data.optBoolean("avc");l.ready=data.optBoolean("approved");display();
                    if(!Cast.notice.isEmpty()){message(Cast.notice);Cast.notice="";}
                    if(l.ready)updateFiles(data.optJSONArray("files"));
                    ui.postDelayed(tick,1200);
                });
            }catch(Exception e){
                ui.post(()->{
                    if(dead||l!=link)return;
                    if(e instanceof Link.Expired||SystemClock.elapsedRealtime()-lastOK>16000){
                        disconnect("Terminó la conexión con el Hub. Genera un nuevo QR.");return;
                    }
                    state.setText("Reconectando…");ui.postDelayed(tick,1700);
                });
            }
        });
    }
    static String size(long bytes){return bytes>=1073741824L?String.format(Locale.getDefault(),"%.2f GiB",bytes/1073741824.0):bytes<1048576?Math.round(bytes/1024.0)+" KiB":String.format(Locale.getDefault(),"%.1f MiB",bytes/1048576.0);}
    void updateFiles(JSONArray arr){
        if(arr==null||lastList.equals(arr.toString()))return;
        tabFiles.setText(arr.length()==0?"Archivos":"Archivos  ·  "+arr.length());
        lastList=arr.toString();items.removeAllViews();
        if(arr.length()==0)text(items,"Aquí aparecerán los archivos del Hub.",14,SUB);
        for(int i=0;i<arr.length();i++){
            JSONObject f=arr.optJSONObject(i);if(f==null)continue;
            String name=f.optString("Name"),id=f.optString("ID");
            text(items,name+" · "+size(f.optLong("Size")),14,SUB);
            button(items,"Guardar en Android",0xff313f5c,()->{
                if(sending)return;
                selected=id;
                String ext=name.substring(name.lastIndexOf('.')+1).toLowerCase(Locale.ROOT);
                String type=android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(type==null?"application/octet-stream":type).putExtra(Intent.EXTRA_TITLE,name),SAVE);
            });
        }
    }
    void disconnect(String why){
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);requestedLink=null;requestedControl=false;filesPage=false;Cast.revoke();ui.removeCallbacks(tick);stopService(new Intent(this,Cast.class));
        if(link!=null)link.close();link=null;selected=null;lastList="";progress.setText("");sending=false;up.setEnabled(true);
        items.removeAllViews();display();message(why);
    }
    void transfer(List<Uri> inputs,Uri destination){
        Link l=link;String id=selected;
        if(l==null||!l.ready||sending)return;
        sending=true;getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);up.setEnabled(false);message("");progress.setText("Preparando…");
        files.execute(()->{
            String result="Guardado en Android.";
            Link.Progress callback=(n,total)->ui.post(()->{if(l==link)progress.setText(size(n)+(total>0?" / "+size(total):""));});
            ContentResolver resolver=getContentResolver();
            try{
                if(destination!=null){
                    try(OutputStream out=resolver.openOutputStream(destination,"w")){
                        if(out==null)throw new IOException();
                        l.request("/file?id="+Link.encode(id),null,0,out,callback);
                    }
                }else{
                    for(Uri uri:inputs){
                        JSONObject limits=l.status();
                        long available=limits.optLong("maxBytes",Link.LIMIT)-limits.optLong("reserved");
                        if(limits.optInt("slotsUsed")>=limits.optInt("maxFiles",100))throw new IOException("Quita archivos en el Hub antes de seguir.");
                        String name="Archivo";long size=-1;
                        try(Cursor c=resolver.query(uri,new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE},null,null,null)){
                            if(c!=null&&c.moveToFirst()){
                                int a=c.getColumnIndex(OpenableColumns.DISPLAY_NAME),b=c.getColumnIndex(OpenableColumns.SIZE);
                                if(a>=0&&!c.isNull(a))name=c.getString(a);
                                if(b>=0&&!c.isNull(b))size=c.getLong(b);
                            }
                        }
                        if(size>l.serverLimit)throw new IOException("El máximo por archivo es "+size(l.serverLimit)+".");
                        if(size>=0&&size>available)throw new IOException("Quedan "+size(available)+" en esta sesión. Guarda y quita archivos en el Hub.");
                        try(InputStream in=resolver.openInputStream(uri)){
                            if(in==null)throw new IOException();
                            l.request("/put?name="+Link.encode(name),in,size,null,callback);
                        }
                    }
                    result="Enviados al Hub · "+inputs.size()+". Pulsa Guardar en Windows.";
                }
            }catch(Exception e){result="Transferencia incompleta. "+(e.getMessage()==null?"Revisa la conexión.":e.getMessage());}
            String done=result;
            ui.post(()->{if(l==link&&!dead){sending=false;getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);progress.setText(done);up.setEnabled(true);}});
        });
    }
    @Override protected void onActivityResult(int request,int status,Intent data){
        super.onActivityResult(request,status,data);
        if(status!=RESULT_OK||data==null){if(request==SHARE)requestedLink=null;return;}
        if(request==SCAN){connect(data.getStringExtra("qr"));return;}
        if(link==null||!link.ready)return;
        if(request==SHARE){
            if(requestedLink!=link||Cast.running||!link.monitorId.isEmpty())return;
            boolean allow=Touch.INCLUDED&&requestedControl&&Touch.available();
            requestedLink=null;requestedControl=false;
            try{startForegroundService(new Intent(this,Cast.class).putExtra("permission",data)
                .putExtra("fps",link.video?target:0).putExtra("control",allow).putExtra("session",link.token));}
            catch(Exception e){message("No se pudo iniciar la captura.");}
        }else if(request==UPLOAD){
            List<Uri> uris=new ArrayList<>();ClipData clip=data.getClipData();
            if(clip!=null){for(int i=0;i<clip.getItemCount();i++)uris.add(clip.getItemAt(i).getUri());}
            else if(data.getData()!=null)uris.add(data.getData());
            if(!uris.isEmpty())transfer(uris,null);
        }else if(request==SAVE&&data.getData()!=null&&selected!=null)transfer(null,data.getData());
    }
    @Override protected void onDestroy(){
        dead=true;ui.removeCallbacksAndMessages(null);
        if(isFinishing()&&link!=null)disconnect("");
        net.shutdownNow();files.shutdownNow();super.onDestroy();
    }
}
