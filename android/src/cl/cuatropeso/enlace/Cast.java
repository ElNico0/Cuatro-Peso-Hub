package cl.cuatropeso.enlace;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.view.*;
import android.graphics.*;
import android.hardware.display.*;
import android.media.*;
import android.media.projection.*;
import android.util.DisplayMetrics;
import java.io.*;
import java.nio.*;
import java.util.concurrent.*;

public class Cast extends Service {
    static volatile boolean running;
    static volatile Cast active;
    static volatile String details="";
    volatile Live live;
    long began;
    static boolean controlling(){
        Cast c=active;
        return c!=null&&c.live!=null&&c.live.control&&Touch.available();
    }
    static void revoke(){
        Cast c=active;
        if(c!=null&&c.live!=null)c.live.control=false;
    }
    final BroadcastReceiver off=new BroadcastReceiver(){
        public void onReceive(Context c,Intent i){if(Intent.ACTION_SCREEN_OFF.equals(i.getAction())){revoke();stopSelf();}}
    };
    static volatile String notice="";
    static final String STOP="cl.cuatropeso.enlace.STOP";
    final Handler ui=new Handler(Looper.getMainLooper());
    final HandlerThread capture=new HandlerThread("Enlace imagen");
    final ExecutorService sender=Executors.newSingleThreadExecutor();
    final Object lock=new Object();
    volatile boolean ended,sending;
    volatile ImageReader reader;
    volatile byte[] last;
    volatile long sentAt;
    long frameAt;
    VirtualDisplay display;
    MediaProjection projection;
    int width,height,dpi;
    ByteBuffer packed;
    Bitmap bitmap;
    final ByteArrayOutputStream buf=new ByteArrayOutputStream(160000);
    Link link;
    final MediaProjection.Callback callback=new MediaProjection.Callback(){
        @Override public void onStop(){revoke();stopSelf();}
        @Override public void onCapturedContentVisibilityChanged(boolean visible){
            if(!visible)revoke();
        }
        @Override public void onCapturedContentResize(int w,int h){
            if(live!=null){live.resize(w,h);return;}
            if(!ended&&display!=null)try{resize(w,h);}catch(Exception e){fail("Se interrumpió la captura al cambiar el tamaño.");}
        }
    };
    public IBinder onBind(Intent i){return null;}
    public void onCreate(){
        super.onCreate();
        registerReceiver(off,new IntentFilter(Intent.ACTION_SCREEN_OFF));
        NotificationChannel channel=new NotificationChannel("screen","Pantalla compartida",NotificationManager.IMPORTANCE_LOW);
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(intent==null||STOP.equals(intent.getAction())){revoke();stopSelf();return START_NOT_STICKY;}
        if(running)return START_NOT_STICKY;
        link=Link.current;
        if(link==null||!link.ready||link.closed||!link.token.equals(intent.getStringExtra("session"))){stopSelf();return START_NOT_STICKY;}
        int fps=link.video?intent.getIntExtra("fps",30):0;
        boolean control=Touch.INCLUDED&&fps>0&&intent.getBooleanExtra("control",false)&&Touch.available();
        try{
            PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,Cast.class).setAction(STOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            PendingIntent open=PendingIntent.getActivity(this,1,new Intent(this,Main.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n=new Notification.Builder(this,"screen").setSmallIcon(android.R.drawable.ic_menu_view)
                .setContentTitle("Compartiendo pantalla con el Hub").setContentText(control?"Detener finaliza el video y cualquier control del PC":"Pulsa Detener para finalizar la transmisión")
                .setContentIntent(open).setOngoing(true).addAction(android.R.drawable.ic_media_pause,"Detener",stop).build();
            if(Build.VERSION.SDK_INT>=29)startForeground(42,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);else startForeground(42,n);
            Intent permission=intent.getParcelableExtra("permission");
            if(permission==null)throw new IllegalStateException();
            projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,permission);
            projection.registerCallback(callback,ui);
            active=this;running=true;began=SystemClock.elapsedRealtime();
            if(fps>0){
                details="Preparando video…";
                live=new Live(this,fps==60?60:30,control);
                live.start();
            }else{
                details="Compatible  ·  JPEG  ·  10 FPS máx.";
                capture.start();sizeFromScreen();
                display=projection.createVirtualDisplay("Cuatro Peso Enlace",width,height,dpi,DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,reader.getSurface(),null,ui);
                if(display==null)throw new IllegalStateException();
            }
            ui.postDelayed(heartbeat,1000);
        }catch(Exception e){fail("Android no pudo iniciar la captura. Vuelve a conceder el permiso.");}
        return START_NOT_STICKY;
    }
    void fail(String why){if(ended)return;if(live!=null)live.control=false;notice=why;ui.post(this::stopSelf);}
    void sizeFromScreen(){
        Display source=getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY);
        DisplayMetrics m=new DisplayMetrics();source.getRealMetrics(m);
        dpi=getResources().getConfiguration().densityDpi;
        if(live!=null)live.resize(m.widthPixels,m.heightPixels);else resize(m.widthPixels,m.heightPixels);
    }
    @Override public void onConfigurationChanged(Configuration c){
        super.onConfigurationChanged(c);
        if(Build.VERSION.SDK_INT<34&&running&&(display!=null||live!=null))try{sizeFromScreen();}catch(Exception e){fail("Captura interrumpida.");}
    }
    void resize(int w,int h){
        if(w<1||h<1)return;
        double factor=Math.min(1.0,1280.0/Math.max(w,h));
        int nw=Math.max(1,(int)Math.round(w*factor)),nh=Math.max(1,(int)Math.round(h*factor));
        if(nw==width&&nh==height)return;
        width=nw;height=nh;
        ImageReader old=reader;
        reader=ImageReader.newInstance(width,height,PixelFormat.RGBA_8888,3);
        reader.setOnImageAvailableListener(this::frame,new Handler(capture.getLooper()));
        if(display!=null){display.resize(width,height,dpi);display.setSurface(reader.getSurface());}
        if(old!=null)synchronized(lock){old.close();}
    }
    void frame(ImageReader source){
        synchronized(lock){
            if(ended||source!=reader)return;
            try(Image img=source.acquireLatestImage()){
                long now=SystemClock.elapsedRealtime();
                if(img==null||sending||now-frameAt<95)return;
                frameAt=now;
                Image.Plane plane=img.getPlanes()[0];
                int w=img.getWidth(),h=img.getHeight(),stride=plane.getRowStride();
                if(plane.getPixelStride()!=4)throw new IOException("RGBA");
                ByteBuffer pixels=plane.getBuffer();
                if(stride!=w*4){
                    if(packed==null||packed.capacity()<w*h*4)packed=ByteBuffer.allocateDirect(w*h*4);
                    packed.clear();
                    for(int i=0;i<h;i++){
                        pixels.limit(i*stride+w*4);pixels.position(i*stride);packed.put(pixels);
                    }
                    packed.flip();pixels=packed;
                }
                if(bitmap==null||bitmap.getWidth()!=w||bitmap.getHeight()!=h){
                    if(bitmap!=null)bitmap.recycle();
                    bitmap=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);
                }
                buf.reset();
                bitmap.copyPixelsFromBuffer(pixels);
                if(!bitmap.compress(Bitmap.CompressFormat.JPEG,74,buf))throw new IOException("JPEG");
                last=buf.toByteArray();transmit(last);
            }catch(Exception e){if(!ended&&source==reader)fail("No se pudo leer la pantalla.");}
        }
    }
    void transmit(byte[] jpg){
        if(sending||ended||jpg==null)return;
        sending=true;
        sender.execute(()->{
            try{
                if(!ended&&!link.closed)link.post("/frame",jpg);
                sentAt=SystemClock.elapsedRealtime();
            }catch(Exception e){if(!ended)fail("Se perdió la conexión de pantalla.");}
            finally{sending=false;}
        });
    }
    final Runnable heartbeat=new Runnable(){public void run(){
        if(ended)return;
        if(link.closed||!link.ready||getSystemService(KeyguardManager.class).isKeyguardLocked()||!getSystemService(PowerManager.class).isInteractive()){
            revoke();stopSelf();return;
        }
        if(live!=null){
            if(SystemClock.elapsedRealtime()-Math.max(began,live.lastSent)>10000){
                fail("Sin señal de video. Prueba el modo Compatible.");return;
            }
        }else synchronized(lock){if(SystemClock.elapsedRealtime()-sentAt>3000)transmit(last);}
        ui.postDelayed(this,1000);
    }};
    @Override public void onDestroy(){
        ended=true;running=false;active=null;details="";ui.removeCallbacks(heartbeat);
        unregisterReceiver(off);
        if(live!=null)live.stop();
        if(projection!=null)projection.unregisterCallback(callback);
        if(display!=null)display.release();
        synchronized(lock){if(reader!=null)reader.close();last=null;packed=null;if(bitmap!=null)bitmap.recycle();}
        if(projection!=null)projection.stop();
        if(capture.isAlive())capture.quitSafely();
        if(live==null&&link!=null&&!link.closed)sender.execute(()->{try{link.post("/pause",new byte[0]);}catch(Exception ignored){}});
        sender.shutdown();stopForeground(true);super.onDestroy();
    }
}
