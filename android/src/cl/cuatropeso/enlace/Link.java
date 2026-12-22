package cl.cuatropeso.enlace;

import android.os.Build;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.security.*;
import java.security.cert.*;
import java.util.*;
import javax.net.ssl.*;

final class Link {
    static volatile Link current;
    final String endpoint, invite;
    final SSLSocketFactory factory;
    volatile String token, code;
    volatile boolean ready,closed,video,avc;
    private final Set<HttpsURLConnection> active = Collections.synchronizedSet(new HashSet<>());
    static final long LIMIT=10L<<30;
    volatile long serverLimit=1L<<30;
    volatile String monitorId="";
    volatile boolean monitorAvailable;

    Link(String qr) throws Exception {
        String[] p=qr.split("[|]",-1);
        if(p.length!=4 || !p[0].equals("CPH1") || !p[1].matches("[0-9]{1,3}([.][0-9]{1,3}){3}:[0-9]{1,5}") ||
           !p[2].matches("[A-Z2-7]{26,64}") || !p[3].matches("[0-9a-f]{64}"))
            throw new IOException("Escanea el QR de Cuatro Peso Enlace.");
        String[] host=p[1].split(":");
        String[] octets=host[0].split("[.]");
        byte[] ip=new byte[4];
        for(int i=0;i<4;i++){
            int v=Integer.parseInt(octets[i]);
            if(v>255||!Integer.toString(v).equals(octets[i]))throw new IOException("Dirección inválida.");
            ip[i]=(byte)v;
        }
        int port=Integer.parseInt(host[1]);
        if(!InetAddress.getByAddress(ip).isSiteLocalAddress() || port<1 || port>65535)
            throw new IOException("Solo se permiten equipos de la red privada.");
        endpoint="https://"+p[1];invite=p[2];
        byte[] pin=new byte[32];
        for(int i=0;i<32;i++)pin[i]=(byte)Integer.parseInt(p[3].substring(i*2,i*2+2),16);
        X509TrustManager verifier=new X509TrustManager(){
            public X509Certificate[] getAcceptedIssuers(){return new X509Certificate[0];}
            public void checkClientTrusted(X509Certificate[] c,String t)throws CertificateException{throw new CertificateException();}
            public void checkServerTrusted(X509Certificate[] c,String t)throws CertificateException{
                if(c==null||c.length==0)throw new CertificateException();
                c[0].checkValidity();
                try{
                    if(!MessageDigest.isEqual(pin,MessageDigest.getInstance("SHA-256").digest(c[0].getEncoded())))
                        throw new CertificateException("El certificado del Hub no coincide con el QR.");
                }catch(NoSuchAlgorithmException e){throw new CertificateException(e);}
            }
        };
        SSLContext tls=SSLContext.getInstance("TLS");
        tls.init(null,new TrustManager[]{verifier},null);
        factory=tls.getSocketFactory();
    }
    static String encode(String s)throws IOException{return URLEncoder.encode(s,"UTF-8");}
    interface Progress {void bytes(long n,long total);}
    static void pipe(InputStream in,OutputStream out,long total,Progress progress)throws IOException{
        byte[] buf=new byte[65536];int n;long count=0,last=0;
        while((n=in.read(buf))!=-1){
            count+=n;
            if(count>LIMIT)throw new IOException("El archivo supera 10 GiB.");
            out.write(buf,0,n);
            long now=android.os.SystemClock.elapsedRealtime();
            if(progress!=null&&now-last>180){progress.bytes(count,total);last=now;}
        }
        if(total>=0&&count!=total)throw new EOFException("Transferencia incompleta.");
        if(progress!=null)progress.bytes(count,total);
    }
    static final class Expired extends IOException {Expired(){super("Sesión vencida o QR utilizado. Genera otro QR en el PC.");}}
    byte[] request(String route,InputStream src,long length,OutputStream dest,Progress progress)throws Exception{
        if(closed&&!route.equals("/bye"))throw new Expired();
        HttpsURLConnection c=(HttpsURLConnection)new URL(endpoint+route).openConnection(Proxy.NO_PROXY);
        active.add(c);
        try{
            c.setSSLSocketFactory(factory);
            c.setUseCaches(false);c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(5500);c.setReadTimeout(route.equals("/frame")?5000:20000);
            c.setRequestProperty("Authorization","Bearer "+(route.startsWith("/pair?")?invite:token));
            c.setRequestProperty("Accept-Encoding","identity");
            if(src!=null){
                c.setRequestMethod("POST");c.setDoOutput(true);
                c.setRequestProperty("Content-Type","application/octet-stream");
                if(length>=0)c.setFixedLengthStreamingMode(length);else c.setChunkedStreamingMode(65536);
                try(OutputStream out=new BufferedOutputStream(c.getOutputStream(),65536)){pipe(src,out,length,progress);}
            }
            int code=c.getResponseCode();
            if(code==403)throw new Expired();
            if(code==413)throw new IOException("Se alcanzó el límite. Guarda y quita archivos en Windows.");
            if(code==507)throw new IOException("No queda espacio en el disco temporal del PC.");
            if(code<200||code>=300)throw new IOException("El Hub respondió con error "+code+".");
            if(code==204)return null;
            try(InputStream in=c.getInputStream()){
                if(dest!=null){
                    long bytes=c.getContentLengthLong();
                    if(bytes>LIMIT)throw new IOException("El archivo supera 10 GiB.");
                    pipe(in,dest,bytes,progress);
                    return null;
                }
                ByteArrayOutputStream data=new ByteArrayOutputStream();
                byte[] buf=new byte[4096];int n;
                while((n=in.read(buf))!=-1){
                    if(data.size()+n>262144)throw new IOException("Respuesta inválida.");
                    data.write(buf,0,n);
                }
                return data.toByteArray();
            }
        }finally{active.remove(c);c.disconnect();}
    }
    byte[] post(String route,byte[] data)throws Exception{return request(route,new ByteArrayInputStream(data),data.length,null,null);}
    void pair()throws Exception{
        JSONObject info=new JSONObject(new String(post("/pair?monitor=1&name="+encode(Build.MODEL),new byte[0]),"UTF-8"));
        code=info.getString("code");token=info.getString("token");
    }
    JSONObject status()throws Exception{return new JSONObject(new String(request("/status",null,0,null,null),"UTF-8"));}
    HttpsURLConnection openMonitor(String id)throws Exception{
        if(closed||!ready||id.isEmpty()||!id.equals(monitorId))throw new Expired();
        HttpsURLConnection c=(HttpsURLConnection)new URL(endpoint+"/monitor?id="+encode(id)).openConnection(Proxy.NO_PROXY);
        c.setSSLSocketFactory(factory);c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        c.setRequestProperty("Authorization","Bearer "+token);
        c.setRequestProperty("Accept-Encoding","identity");
        c.setConnectTimeout(5500);c.setReadTimeout(8000);
        active.add(c);
        return c;
    }
    void closeMonitor(HttpsURLConnection c){active.remove(c);c.disconnect();}
    void close(){
        closed=true;ready=false;
        if(current==this)current=null;
        new Thread(()->{
            HttpsURLConnection[] all;
            synchronized(active){all=active.toArray(new HttpsURLConnection[0]);}
            for(HttpsURLConnection c:all)c.disconnect();
            if(token!=null)try{post("/bye",new byte[0]);}catch(Exception ignored){}
        }).start();
    }
}
