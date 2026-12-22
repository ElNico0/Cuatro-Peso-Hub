package cl.cuatropeso.enlace;

import android.hardware.display.*;
import android.media.*;
import android.os.*;
import android.util.DisplayMetrics;
import android.view.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

// One MediaProjection and one virtual display per authorization. Rotation only
// replaces the codec surface. No bitmap conversion in the live path.
final class Live {
    final Cast owner;
    final Link link;
    final int target;
    final AtomicBoolean requestKey=new AtomicBoolean();
    volatile boolean stopped,control;
    volatile VideoPipe pipe;
    volatile int seq,firstSeq,width,height;
    volatile long lastSent;
    volatile long desired;
    private long configured;
    private int fps,bitrate,ceiling,slowWrites;
    private long lastAdjustment;
    private boolean fixedRate;
    private boolean avc;
    private MediaCodec codec;
    private VirtualDisplay screen;
    private Surface input;
    private byte[] config={},buffer=new byte[96*1024];
    private static final byte[] EMPTY={};
    private boolean started;
    private final int density;

    Live(Cast owner,int target,boolean control){
        this.owner=owner;this.link=owner.link;this.target=target;this.control=control;
        density=owner.getResources().getConfiguration().densityDpi;
        DisplayMetrics m=new DisplayMetrics();
        owner.getSystemService(DisplayManager.class).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(m);
        resize(m.widthPixels,m.heightPixels);
    }
    void resize(int w,int h){if(w>0&&h>0)desired=((long)w<<32)|h;}
    boolean fits(int w,int h){
        return width>0&&height>0&&Math.abs((double)width*h/(height*(double)w)-1)<.035;
    }
    boolean authorized(int frame){
        return control&&Cast.active==owner&&owner.live==this&&Cast.running&&!owner.ended&&!stopped&&
            link==Link.current&&link.ready&&!link.closed&&frame>=firstSeq&&frame>0&&frame<=seq&&seq-frame<=40&&
            SystemClock.elapsedRealtime()-lastSent<2400;
    }
    void start(){new Thread(this::run,"Enlace video").start();}
    void stop(){
        stopped=true;control=false;
        VideoPipe p=pipe;if(p!=null)new Thread(p::close,"Enlace cierre").start();
    }
    void receive(){
        try{
            while(!stopped){
                int[] a=pipe.read();
                if(a[0]==0){requestKey.set(true);continue;}
                if(Touch.INCLUDED&&authorized(a[0])){
                    long now=SystemClock.elapsedRealtime();
                    owner.ui.post(()->{if(SystemClock.elapsedRealtime()-now<300)Touch.apply(this,a);});
                }
            }
        }catch(Exception e){if(!stopped)owner.fail("El visor se desconectó.");}
    }
    static boolean hardware(MediaCodecInfo c){
        if(Build.VERSION.SDK_INT>=29)return c.isHardwareAccelerated();
        String name=c.getName().toLowerCase(Locale.ROOT);
        return !(name.startsWith("omx.google.")||name.startsWith("c2.android.")||name.contains(".sw."));
    }
    void freeEncoder(){
        if(codec!=null){
            if(started)try{codec.stop();}catch(Exception ignored){}
            try{codec.release();}catch(Exception ignored){}
            codec=null;started=false;
        }
        if(input!=null){input.release();input=null;}
    }
    boolean tryCodec(MediaCodecInfo info,String mime,int w,int h,int rate){
        try{
            MediaCodecInfo.CodecCapabilities caps=info.getCapabilitiesForType(mime);
            boolean surface=false;
            for(int f:caps.colorFormats)if(f==MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)surface=true;
            if(!surface||!caps.getVideoCapabilities().areSizeAndRateSupported(w,h,rate))return false;
            MediaFormat format=MediaFormat.createVideoFormat(mime,w,h);
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            ceiling=bitrate=caps.getVideoCapabilities().getBitrateRange().clamp(Math.max(1200000,(int)(w*h*(rate==60?7.5:4.2))));
            format.setInteger(MediaFormat.KEY_BIT_RATE,bitrate);
            slowWrites=0;fixedRate=false;lastAdjustment=SystemClock.elapsedRealtime();
            format.setInteger(MediaFormat.KEY_FRAME_RATE,rate);
            format.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
            format.setLong(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER,350000L);
            if(Build.VERSION.SDK_INT>=29){
                format.setFloat(MediaFormat.KEY_MAX_FPS_TO_ENCODER,(float)rate);
                format.setInteger(MediaFormat.KEY_MAX_B_FRAMES,0);
            }
            if(mime.equals("video/avc"))format.setInteger(MediaFormat.KEY_PROFILE,MediaCodecInfo.CodecProfileLevel.AVCProfileBaseline);
            codec=MediaCodec.createByCodecName(info.getName());
            codec.configure(format,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
            input=codec.createInputSurface();codec.start();started=true;
            width=w;height=h;fps=rate;avc=mime.equals("video/avc");config=EMPTY;
            Cast.details=(avc?"H.264":"VP8")+"  ·  "+w+" × "+h+"  ·  "+rate+" FPS máx."+(hardware(info)?"  ·  Hardware":"  ·  CPU");
            return true;
        }catch(Exception e){freeEncoder();return false;}
    }
    void configure()throws Exception{
        configured=desired;
        int w=(int)(configured>>32),h=(int)configured;
        firstSeq=seq+1;
        if(screen!=null)screen.setSurface(null);
        freeEncoder();
        MediaCodecInfo[] all=new MediaCodecList(MediaCodecList.REGULAR_CODECS).getCodecInfos();
        String[] types=link.avc?new String[]{"video/avc","video/x-vnd.on2.vp8"}:new String[]{"video/x-vnd.on2.vp8"};
        outer:for(boolean accelerated:new boolean[]{true,false}){
            for(int rate:target==60&&accelerated?new int[]{60,30}:new int[]{30}){
                for(int dimension:new int[]{1280,960,720}){
                    double scale=Math.min(1.0,(double)dimension/Math.max(w,h));
                    int nw=Math.max(16,16*(int)Math.round(w*scale/16)),nh=Math.max(16,16*(int)Math.round(h*scale/16));
                    for(String mime:types)for(MediaCodecInfo info:all){
                        if(stopped)return;
                        if(!info.isEncoder()||hardware(info)!=accelerated||!Arrays.asList(info.getSupportedTypes()).contains(mime))continue;
                        if(tryCodec(info,mime,nw,nh,rate))break outer;
                    }
                }
            }
        }
        if(codec==null)throw new IOException("Sin codificador");
        if(stopped)return;
        if(screen==null){
            screen=owner.projection.createVirtualDisplay("Enlace en vivo",width,height,density,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,input,null,owner.ui);
            if(screen==null)throw new IOException("Captura no disponible");
        }else{screen.resize(width,height,density);screen.setSurface(input);}
        requestKey.set(true);
    }
    // Adapt only after repeated socket stalls. A single large keyframe
    // should not lower picture quality on an otherwise fast connection.
    void tune(long began){
        if(fixedRate||ceiling<=1000000)return;
        long now=SystemClock.elapsedRealtime();
        if(now-began>Math.max(28,1400/fps))slowWrites++;
        if(now-lastAdjustment<1600)return;
        int next=bitrate;
        if(slowWrites>=3)next=Math.max(1000000,bitrate*3/4);
        else if(slowWrites==0)next=Math.min(ceiling,bitrate+250000);
        slowWrites=0;lastAdjustment=now;
        if(next==bitrate)return;
        Bundle change=new Bundle();
        change.putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE,next);
        try{codec.setParameters(change);bitrate=next;}catch(Exception ignored){fixedRate=true;}
    }
    int flags(){return (Touch.INCLUDED&&control&&Touch.available()?2:0)|(avc?4:0)|(fps==60?8:0);}
    void run(){
        try{
            pipe=new VideoPipe(link);
            if(stopped)return;
            new Thread(this::receive,"Enlace gestos").start();
            MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
            long lastKey=0;
            while(!stopped&&!owner.ended&&!link.closed){
                if(configured!=desired){configure();continue;}
                if(requestKey.getAndSet(false)){
                    Bundle data=new Bundle();data.putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME,0);
                    try{codec.setParameters(data);}catch(Exception ignored){}
                }
                int index=codec.dequeueOutputBuffer(info,18000);
                if(index==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED&&avc){
                    MediaFormat out=codec.getOutputFormat();ByteArrayOutputStream init=new ByteArrayOutputStream();
                    for(String key:new String[]{"csd-0","csd-1"}){
                        ByteBuffer b=out.getByteBuffer(key);
                        if(b!=null){byte[] part=new byte[b.remaining()];b.get(part);init.write(part);}
                    }
                    config=init.toByteArray();
                }
                if(index<0){
                    if(seq>=firstSeq&&seq>0&&SystemClock.elapsedRealtime()-lastSent>850){
                        pipe.frame(seq,width,height,flags(),EMPTY,EMPTY,0);
                        lastSent=SystemClock.elapsedRealtime();
                    }
                    continue;
                }
                boolean key=(info.flags&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0;
                boolean init=(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)!=0;
                int n=info.size;
                try{
                    if(n<=0)continue;
                    if(n>3000000)throw new IOException();
                    if(buffer.length<n)buffer=new byte[n];
                    ByteBuffer out=codec.getOutputBuffer(index);
                    out.position(info.offset);out.limit(info.offset+n);out.get(buffer,0,n);
                    if(init){if(avc)config=Arrays.copyOf(buffer,n);continue;}
                }finally{codec.releaseOutputBuffer(index,false);}
                if(stopped)break;
                if(key)lastKey=SystemClock.elapsedRealtime();
                if(SystemClock.elapsedRealtime()-lastKey>1600){requestKey.set(true);lastKey=SystemClock.elapsedRealtime();}
                long began=SystemClock.elapsedRealtime();
                pipe.frame(++seq,width,height,flags()|(key?1:0),key&&avc?config:EMPTY,buffer,n);
                lastSent=SystemClock.elapsedRealtime();
                tune(began);
            }
        }catch(Exception e){if(!stopped&&!owner.ended)owner.fail("Se interrumpió el video. Prueba 30 FPS o Compatible.");}
        finally{
            control=false;stopped=true;
            if(pipe!=null)pipe.close();
            if(screen!=null)try{screen.release();}catch(Exception ignored){}
            freeEncoder();
        }
    }
}
