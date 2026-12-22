package cl.cuatropeso.enlace;

import android.app.*;
import android.os.*;
import android.content.*;
import android.view.*;
import android.widget.*;
import android.graphics.*;
import android.hardware.Camera;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.util.concurrent.*;

@SuppressWarnings("deprecation")
public class Scan extends Skin implements TextureView.SurfaceTextureListener {
    Camera cam;
    TextureView view;
    final ExecutorService reader=Executors.newSingleThreadExecutor();
    volatile boolean busy;
    boolean found;
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        FrameLayout frame=new FrameLayout(this);
        view=new TextureView(this);frame.addView(view);view.setSurfaceTextureListener(this);
        LinearLayout header=column();
        header.setPadding(dp(22),dp(44),dp(22),dp(20));header.setBackgroundColor(0xe40d1729);
        text(header,"CUATRO PESO   /   ENLACE",11,ICE);
        text(header,"Escanea el QR del Hub",23,TEXT);
        frame.addView(header,new FrameLayout.LayoutParams(-1,-2,Gravity.TOP));
        LinearLayout footer=column();
        footer.setPadding(dp(22),dp(10),dp(22),dp(42));footer.setBackgroundColor(0xe40d1729);
        text(footer,"Centra el código de tu PC en la cámara.",15,TEXT).setGravity(Gravity.CENTER);
        button(footer,"Cancelar",MUTED,this::finish);
        frame.addView(footer,new FrameLayout.LayoutParams(-1,-2,Gravity.BOTTOM));
        frame.setOnApplyWindowInsetsListener((v,insets)->{
            header.setPadding(dp(22),dp(13)+insets.getSystemWindowInsetTop(),dp(22),dp(20));
            footer.setPadding(dp(22),dp(10),dp(22),dp(18)+insets.getSystemWindowInsetBottom());return insets;
        });
        setContentView(frame);
    }
    void open(){
        if(cam!=null||!view.isAvailable()||isFinishing())return;
        try{
            cam=Camera.open();
            Camera.Parameters p=cam.getParameters();
            Camera.Size best=null;
            for(Camera.Size size:p.getSupportedPreviewSizes())
                if(size.width<=1280&&(best==null||size.width>best.width))best=size;
            if(best!=null)p.setPreviewSize(best.width,best.height);
            if(p.getSupportedFocusModes().contains("continuous-picture"))p.setFocusMode("continuous-picture");
            p.setPreviewFormat(ImageFormat.NV21);
            cam.setParameters(p);cam.setDisplayOrientation(90);cam.setPreviewTexture(view.getSurfaceTexture());
            Camera.Size size=cam.getParameters().getPreviewSize();
            int w=size.width,h=size.height;
            float ratio=(float)view.getWidth()*w/(view.getHeight()*h);
            Matrix mat=new Matrix();
            mat.setScale(Math.max(1,1/ratio),Math.max(1,ratio),view.getWidth()/2f,view.getHeight()/2f);
            view.setTransform(mat);
            cam.setPreviewCallback((data,c)->{
                if(busy||data==null||found||reader.isShutdown())return;
                busy=true;
                reader.execute(()->{
                    try{
                        LuminanceSource src=new PlanarYUVLuminanceSource(data,w,h,0,0,w,h,false);
                        String text=new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src))).getText();
                        if(text.startsWith("CPH1|"))runOnUiThread(()->{
                            if(found||isFinishing()||cam==null)return;
                            found=true;setResult(RESULT_OK,new Intent().putExtra("qr",text));finish();
                        });
                    }catch(Exception ignored){}finally{busy=false;}
                });
            });
            cam.startPreview();
        }catch(Exception e){release();Toast.makeText(this,"No se pudo abrir la cámara.",Toast.LENGTH_LONG).show();finish();}
    }
    void release(){if(cam!=null){cam.setPreviewCallback(null);cam.stopPreview();cam.release();cam=null;}}
    public void onSurfaceTextureAvailable(SurfaceTexture t,int w,int h){open();}
    public boolean onSurfaceTextureDestroyed(SurfaceTexture t){release();return true;}
    public void onSurfaceTextureSizeChanged(SurfaceTexture t,int w,int h){}
    public void onSurfaceTextureUpdated(SurfaceTexture t){}
    protected void onResume(){super.onResume();open();}
    protected void onPause(){release();super.onPause();}
    protected void onDestroy(){reader.shutdownNow();super.onDestroy();}
}
