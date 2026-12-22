package cl.cuatropeso.enlace;

import android.app.Activity;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.view.*;
import android.widget.*;

// Native Android views. Uses only system-provided icons so no custom vector XML is required.
abstract class Skin extends Activity {
    static final int DARK=0xff0b101b,PANEL=0xff171f30,TEXT=0xfff5f8ff,SUB=0xffb3bfd6,
        BLUE=0xff296fe4,CYAN=0xff68e7c1,ICE=0xff91caff,MUTED=0xff283652,RED=0xff793345;
    int dp(int n){return Math.round(n*getResources().getDisplayMetrics().density);}
    GradientDrawable paint(int radius,int edge,int... colors){
        GradientDrawable d=new GradientDrawable(GradientDrawable.Orientation.TL_BR,colors);
        d.setCornerRadius(dp(radius));
        if(edge!=0)d.setStroke(dp(1),edge);
        return d;
    }
    GradientDrawable flat(int radius,int color){return paint(radius,0,color,color);}
    void add(LinearLayout parent,View child,int gap){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.topMargin=dp(gap);parent.addView(child,lp);
    }
    void weight(LinearLayout parent,View child,int gap,float width){
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,width);lp.leftMargin=dp(gap);parent.addView(child,lp);
    }
    LinearLayout column(){
        LinearLayout c=new LinearLayout(this);c.setOrientation(LinearLayout.VERTICAL);return c;
    }
    LinearLayout row(LinearLayout parent,int gap){
        LinearLayout r=new LinearLayout(this);r.setGravity(Gravity.CENTER_VERTICAL);add(parent,r,gap);return r;
    }
    LinearLayout card(LinearLayout parent,boolean accent){
        LinearLayout panel=column();
        panel.setBackground(accent?paint(22,0xff344d73,0xff1c3657,0xff19243b,0xff201f39):
                paint(20,0xff2a3549,PANEL,0xff151c2a));
        panel.setPadding(dp(18),dp(12),dp(18),dp(20));add(parent,panel,16);return panel;
    }
    TextView label(String value,int size,int color){
        TextView t=new TextView(this);t.setText(value);t.setTextColor(color);t.setTextSize(size);
        t.setLineSpacing(dp(3),1);t.setIncludeFontPadding(false);
        if(size>=18){t.setTypeface(Typeface.DEFAULT_BOLD);t.setLetterSpacing(-.025f);}
        else if(size<=12){t.setTypeface(Typeface.create("sans-serif-medium",0));t.setLetterSpacing(.095f);}
        return t;
    }
    TextView text(LinearLayout parent,String value,int size,int color){
        TextView t=label(value,size,color);add(parent,t,9);return t;
    }
    Drawable icon(String name,int color,int size){
        int id="monitor".equals(name)?android.R.drawable.ic_menu_view:
            "audio_lines".equals(name)?android.R.drawable.ic_media_play:android.R.drawable.ic_menu_save;
        Drawable d=getDrawable(id);
        if(d==null)return null;
        d=d.mutate();d.setTint(color);d.setBounds(0,0,dp(size),dp(size));return d;
    }
    void iconLabel(TextView v,String name,int color){
        v.setCompoundDrawables(icon(name,color,21),null,null,null);v.setCompoundDrawablePadding(dp(9));
    }
    void step(LinearLayout parent,String index,String desc){
        LinearLayout r=row(parent,14);
        TextView count=label(index,14,ICE);count.setGravity(Gravity.CENTER);count.setBackground(flat(10,0xff253a58));
        r.addView(count,dp(35),dp(35));weight(r,label(desc,14,SUB),12,1);
    }
    void feature(LinearLayout parent,String icon,String title,String note){
        LinearLayout r=row(parent,12);
        ImageView mark=new ImageView(this);mark.setImageDrawable(icon(icon,ICE,24));mark.setBackground(flat(14,0xff243f64));
        mark.setPadding(dp(11),dp(11),dp(11),dp(11));r.addView(mark,dp(46),dp(46));
        LinearLayout c=column();add(c,label(title,18,TEXT),0);add(c,label(note,13,SUB),4);weight(r,c,13,1);
    }
    void style(Button b,int color){
        if(b.getTag() instanceof Integer && (Integer)b.getTag()==color)return;
        b.setTag(color);
        Drawable shape=color==BLUE?paint(14,0x336cbfff,0xff1978de,0xff5151d7):flat(14,color);
        b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33ffffff),shape,null));
    }
    Button action(String title,Runnable run,int size){
        Button b=new Button(this);b.setAllCaps(false);b.setText(title);b.setTextSize(size);
        b.setTypeface(Typeface.create("sans-serif-medium",0));b.setLetterSpacing(0);b.setTextColor(TEXT);
        b.setPadding(dp(6),dp(10),dp(6),dp(10));b.setStateListAnimator(null);
        b.setMinWidth(0);b.setMinimumWidth(0);b.setMinHeight(dp(48));b.setMinimumHeight(dp(48));
        b.setOnClickListener(v->run.run());return b;
    }
    Button button(LinearLayout parent,String title,int color,Runnable run){
        Button b=action(title,run,15);style(b,color);add(parent,b,12);return b;
    }
    Button segment(LinearLayout parent,String title,Runnable run,float width){
        Button b=action(title,run,13);weight(parent,b,parent.getChildCount()==0?0:3,width);return b;
    }
    LinearLayout strip(LinearLayout parent){
        LinearLayout r=row(parent,14);r.setPadding(dp(4),dp(4),dp(4),dp(4));r.setBackground(flat(17,0xff0d1525));return r;
    }
    void select(Button b,boolean on){
        style(b,on?0xff324e82:Color.TRANSPARENT);b.setSelected(on);b.setTextColor(on?TEXT:SUB);
    }
    void show(View v,boolean on){v.setVisibility(on?View.VISIBLE:View.GONE);}
    void enter(View v){
        v.setAlpha(.2f);v.setTranslationY(dp(10));
        v.animate().alpha(1).translationY(0).setDuration(190).start();
    }
}
