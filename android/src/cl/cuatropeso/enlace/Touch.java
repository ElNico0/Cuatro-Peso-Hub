package cl.cuatropeso.enlace;

import android.accessibilityservice.*;
import android.app.KeyguardManager;
import android.app.AlertDialog;
import android.content.Intent;
import android.graphics.Path;
import android.hardware.display.DisplayManager;
import android.os.*;
import android.util.DisplayMetrics;
import android.view.Display;
import android.view.accessibility.AccessibilityEvent;

// Gesture-only accessibility service. No window contents, keyboard events,
// screenshots, clipboard, or automated sequences.
public final class Touch extends AccessibilityService {
    static final boolean INCLUDED=true;
    private static volatile Touch service;
    static void ask(Main app){
        boolean available=available();
        Link paired=app.link;
        AlertDialog dialog=new AlertDialog.Builder(app)
            .setTitle(available?"¿Permitir el control del PC?":"Gestos desde Windows")
            .setMessage("El PC vinculado verá tu pantalla completa y podrá tocar, deslizar y navegar en tu teléfono durante esta transmisión. Usa solo un PC de confianza. Pulsa Detener en la notificación para finalizar.\n\n"+
                (available?"Este permiso vale solo para esta transmisión.":"Para usar esta opción, activa Enlace · Gestos del PC en Accesibilidad y vuelve aquí. Si Android no lo permite, puedes seguir compartiendo solo la imagen."))
            .setNegativeButton("Cancelar",null)
            .setPositiveButton(available?"Autorizar esta vez":"Abrir Accesibilidad",(d,i)->{
                if(app.link!=paired||Cast.running)return;
                if(available&&available())app.begin(true);
                else try{app.startActivity(new Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS));}
                catch(Exception e){app.message("Los gestos no están disponibles en este teléfono.");}
            }).create();
        dialog.show();dialog.getWindow().setBackgroundDrawable(app.flat(20,Skin.PANEL));
    }
    static boolean available(){return service!=null;}
    @Override protected void onServiceConnected(){service=this;}
    @Override public boolean onUnbind(Intent i){if(service==this)service=null;Cast.revoke();return super.onUnbind(i);}
    @Override public void onAccessibilityEvent(AccessibilityEvent ignored){}
    @Override public void onInterrupt(){Cast.revoke();}
    @Override public void onDestroy(){if(service==this)service=null;Cast.revoke();super.onDestroy();}

    static void apply(Live session,int[] a){
        Touch t=service;
        if(t==null||!session.authorized(a[0])||t.getSystemService(KeyguardManager.class).isKeyguardLocked()
                ||!t.getSystemService(PowerManager.class).isInteractive())return;
        DisplayMetrics m=new DisplayMetrics();
        t.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(m);
        if(!session.fits(m.widthPixels,m.heightPixels))return;
        for(int i=2;i<6;i++)if(a[i]<0||a[i]>10000)return;
        if(a[6]<30||a[6]>1600)return;
        try{switch(a[1]){
            case 1:
                Path path=new Path();
                path.moveTo(a[2]*(m.widthPixels-1)/10000f,a[3]*(m.heightPixels-1)/10000f);
                if(a[2]!=a[4]||a[3]!=a[5])path.lineTo(a[4]*(m.widthPixels-1)/10000f,a[5]*(m.heightPixels-1)/10000f);
                GestureDescription.StrokeDescription stroke=new GestureDescription.StrokeDescription(path,0,a[6]);
                t.dispatchGesture(new GestureDescription.Builder().addStroke(stroke).build(),null,null);
                break;
            case 2:t.performGlobalAction(GLOBAL_ACTION_BACK);break;
            case 3:t.performGlobalAction(GLOBAL_ACTION_HOME);break;
            case 4:t.performGlobalAction(GLOBAL_ACTION_RECENTS);break;
        }}catch(RuntimeException e){
            Cast.revoke();Cast.notice="Android interrumpió el control. Continúa solo la imagen.";
        }
    }
}
