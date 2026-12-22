package cl.cuatropeso.enlace;

import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import javax.net.ssl.HttpsURLConnection;

/** The paired computer chooses the display. This viewer accepts no input commands. */
public final class Monitor extends Skin implements SurfaceHolder.Callback {
    private final Handler main=new Handler(Looper.getMainLooper());
    private LinearLayout bar;
    private final Runnable hideBar=()->show(bar,false);
    private TextView status;
    private SurfaceView surface;
    private Link session;
    private String invitation;
    private volatile boolean closed;
    private boolean started;
    private volatile HttpsURLConnection connection;

    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        session=Link.current;
        invitation=getIntent().getStringExtra("id");
        if(session==null||!session.ready||session.closed||Cast.running||invitation==null||
                !invitation.matches("[A-Z2-7]{26,64}")||!invitation.equals(session.monitorId)){
            finish();return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON|WindowManager.LayoutParams.FLAG_SECURE);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN|
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY|View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        FrameLayout frame=new FrameLayout(this);frame.setBackgroundColor(Color.BLACK);
        surface=new SurfaceView(this);
        frame.addView(surface,new FrameLayout.LayoutParams(-1,-1));
        bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackground(flat(16,0xe61a2335));bar.setPadding(dp(16),dp(6),dp(6),dp(6));
        status=label("Conectando al escritorio…",14,ICE);
        weight(bar,status,0,1);
        Button stop=action("Cerrar monitor",this::finish,14);style(stop,MUTED);bar.addView(stop,dp(145),-2);
        FrameLayout.LayoutParams lp=new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM);
        lp.setMargins(dp(40),dp(16),dp(40),dp(24));frame.addView(bar,lp);
        surface.setOnClickListener(v->{
            main.removeCallbacks(hideBar);
            boolean visible=bar.getVisibility()!=View.VISIBLE;
            show(bar,visible);
            if(visible)main.postDelayed(hideBar,4000);
        });
        surface.getHolder().addCallback(this);
        setContentView(frame);
    }
    @Override public void surfaceCreated(SurfaceHolder holder){
        if(started||closed)return;
        started=true;
        new Thread(()->read(holder),"Enlace-Monitor").start();
    }
    @Override public void surfaceChanged(SurfaceHolder h,int format,int width,int height){}
    @Override public void surfaceDestroyed(SurfaceHolder h){stopViewing();}
    @Override public void onStop(){stopViewing();super.onStop();if(!isFinishing())finish();}
    private void stopViewing(){
        closed=true;main.removeCallbacksAndMessages(null);
        HttpsURLConnection c=connection;
        if(c!=null)new Thread(c::disconnect,"Enlace-Cerrar").start();
    }
    private void read(SurfaceHolder holder){
        String notice="El PC detuvo el segundo monitor.";
        Bitmap bitmap=null;
        HttpsURLConnection c=null;
        try{
            c=session.openMonitor(invitation);connection=c;
            if(closed)return;
            if(c.getResponseCode()!=200||!"application/x-cph-monitor".equals(c.getContentType()))
                throw new IOException("Solicitud caducada");
            try(DataInputStream in=new DataInputStream(new BufferedInputStream(c.getInputStream(),65536))){
                byte[] data=new byte[256*1024];
                BitmapFactory.Options o=new BitmapFactory.Options();
                o.inMutable=true;o.inPreferredConfig=Bitmap.Config.ARGB_8888;
                Paint paint=new Paint(Paint.FILTER_BITMAP_FLAG);
                RectF dst=new RectF();
                while(!closed&&!session.closed&&session==Link.current&&session.ready&&!Cast.running){
                    int length=in.readInt();
                    if(length<4||length>(4<<20))throw new IOException("Imagen no válida");
                    if(data.length<length)data=new byte[Math.min(4<<20,length+65536)];
                    in.readFully(data,0,length);
                    if(closed)break;
                    o.inBitmap=null;o.inJustDecodeBounds=true;
                    BitmapFactory.decodeByteArray(data,0,length,o);
                    if(o.outWidth<1||o.outHeight<1||o.outWidth>1920||o.outHeight>1920)throw new IOException("Resolución no válida");
                    boolean first=bitmap==null;
                    if(!first&&(o.outWidth!=bitmap.getWidth()||o.outHeight!=bitmap.getHeight()))throw new IOException("Cambio de pantalla");
                    o.inJustDecodeBounds=false;o.inBitmap=bitmap;
                    bitmap=BitmapFactory.decodeByteArray(data,0,length,o);
                    if(bitmap==null)throw new IOException("Imagen no válida");
                    int w=bitmap.getWidth(),h=bitmap.getHeight();
                    Canvas canvas=holder.lockCanvas();
                    if(canvas==null)break;
                    try{
                        float scale=Math.min(canvas.getWidth()/(float)w,canvas.getHeight()/(float)h);
                        float x=(canvas.getWidth()-w*scale)*.5f,y=(canvas.getHeight()-h*scale)*.5f;
                        dst.set(x,y,x+w*scale,y+h*scale);
                        canvas.drawColor(Color.BLACK);
                        canvas.drawBitmap(bitmap,null,dst,paint);
                    }finally{holder.unlockCanvasAndPost(canvas);}
                    if(first)main.post(()->{
                        if(closed)return;
                        status.setText("Segundo monitor  ·  "+w+" × "+h+"   ·   Toca para ver opciones");
                        main.postDelayed(hideBar,3800);
                    });
                }
            }
        }catch(EOFException end){/* The sender stopped. */}
        catch(Exception problem){notice="No se pudo mantener la imagen. Vuelve a compartir la pantalla desde el Hub.";}
        finally{
            if(bitmap!=null)bitmap.recycle();
            connection=null;
            if(c!=null)session.closeMonitor(c);
            String result=notice;
            main.post(()->{if(!closed){Toast.makeText(this,result,Toast.LENGTH_LONG).show();finish();}});
        }
    }
}
