package cl.cuatropeso.enlace;

import java.io.*;
import java.net.*;
import javax.net.ssl.*;

final class VideoPipe implements Closeable {
    final SSLSocket socket;
    final DataInputStream in;
    final DataOutputStream out;
    VideoPipe(Link link)throws Exception{
        if(link.closed||!link.ready)throw new IOException("Sesión no autorizada");
        URL addr=new URL(link.endpoint);
        socket=(SSLSocket)link.factory.createSocket();
        try{
            socket.setTcpNoDelay(true);socket.setSendBufferSize(128*1024);
            socket.connect(new InetSocketAddress(addr.getHost(),addr.getPort()),4500);
            socket.setSoTimeout(5000);
            // Same per-QR pinned trust manager as the file connection.
            socket.startHandshake();
            in=new DataInputStream(new BufferedInputStream(socket.getInputStream()));
            out=new DataOutputStream(new BufferedOutputStream(socket.getOutputStream(),65536));
            out.writeBytes("GET /video HTTP/1.1\r\nHost: "+addr.getAuthority()+"\r\nAuthorization: Bearer "+link.token+
                "\r\nConnection: Upgrade\r\nUpgrade: cp-video/2\r\n\r\n");
            out.flush();
            StringBuilder headers=new StringBuilder();
            while(!headers.toString().endsWith("\r\n\r\n")){
                if(headers.length()>4096)throw new IOException();
                headers.append((char)in.readUnsignedByte());
            }
            if(!headers.toString().startsWith("HTTP/1.1 101 "))throw new IOException("Actualiza el Hub");
            socket.setSoTimeout(0);
        }catch(Exception e){close();throw e;}
    }
    void frame(int seq,int w,int h,int flags,byte[] prefix,byte[] data,int n)throws IOException{
        out.writeInt(prefix.length+n);out.writeInt(seq);out.writeShort(w);out.writeShort(h);out.writeByte(flags);
        out.write(prefix);out.write(data,0,n);out.flush();
    }
    int[] read()throws IOException{
        int[] a=new int[7];for(int i=0;i<a.length;i++)a[i]=in.readInt();return a;
    }
    public void close(){try{socket.close();}catch(IOException ignored){}}
}
