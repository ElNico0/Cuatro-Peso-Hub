// Local luminance super-resolution inference. The three trained parameter sets
// for FSRCNN-small are imported from Saafke/FSRCNN_Tensorflow (Apache 2.0).
typedef unsigned char byte;
typedef struct {
  float f1[800],b1[32],alpha1[32],f2[160],b2[5],alpha2[5],f3[225],b3[5],alpha3[5],f4[160],b4[32],alpha4[32],f5[512],b5[1];
} Network;
#include "model.h"
#define W 16384
static float features[3][(W+2)*5];
static float lum[5][W+4];
static unsigned char safe[3][W+2];
static inline int clamp(int x,int max){return x<0?0:(x>max?max:x);}
static inline int round8(float v){return v<0?0:v>255?255:(int)(v+.5f);}
static inline float prelu(float x,float a){return x<0?x*a:x;}
static inline float light(byte *p){return .299f*p[0]+.587f*p[1]+.114f*p[2];}
static void readrow(int id,byte* in,int w){
 float *l=lum[id%5]+2;
 for (int x=0;x<w;x++) l[x]=light(in+x*4)*(1.f/255.f);
 l[-2]=l[-1]=l[0];l[w]=l[w+1]=l[w-1];
}
static void layers12(const Network* m, int w,int y,byte *in){
 float *row=features[y%3]+5;
 byte *ok=safe[y%3]+1;
 float *lines[5]; for(int i=0;i<5;i++)lines[i]=lum[(y+i)%5];
 for(int x=0;x<w;x++){
   ok[x]=in[x*4+3]==255;
   float a[32];for(int j=0;j<32;j++)a[j]=m->b1[j];
   for(int i=0;i<5;i++)for(int k=0;k<5;k++){
     const float v=lines[i][x+k];const float *f=m->f1+(i*5+k)*32;
     for(int j=0;j<32;j++)a[j]+=v*f[j];
   }
   for(int j=0;j<32;j++)a[j]=prelu(a[j],m->alpha1[j]);
   for(int j=0;j<5;j++){
     float v=m->b2[j];
     for(int i=0;i<32;i++)v+=a[i]*m->f2[j*32+i];
     row[5*x+j]=prelu(v,m->alpha2[j]);
   }
 }
 ok[-1]=ok[0];ok[w]=ok[w-1];
 for(int j=0;j<5;j++){row[-5+j]=row[j];row[5*w+j]=row[5*(w-1)+j];}
}
static void layers345(const Network* m,byte *out,int w,int h,int y,int s){
 float* rows[3];byte* valid[3];
 for(int i=0;i<3;i++){int k=clamp(y+i-1,h-1)%3;rows[i]=features[k];valid[i]=safe[k];}
 for(int x=0;x<w;x++){
   int ok=1;
   for(int i=0;i<3;i++)ok&=valid[i][x]&valid[i][x+1]&valid[i][x+2];
   if(!ok) continue;
   float a[5],b[32],r[16];
   for(int j=0;j<5;j++)a[j]=m->b3[j];
   for(int i=0;i<3;i++)for(int k=0;k<15;k++){
     float z=rows[i][x*5+k];
     for(int j=0;j<5;j++)a[j]+=z*m->f3[(15*i+k)*5+j];
   }
   for(int j=0;j<5;j++)a[j]=prelu(a[j],m->alpha3[j]);
   for(int j=0;j<32;j++){
     float z=m->b4[j];
     for(int k=0;k<5;k++)z+=a[k]*m->f4[k*32+j];
     b[j]=prelu(z,m->alpha4[j]);
   }
   for(int j=0;j<16;j++)r[j]=m->b5[0];
   for(int k=0;k<32;k++)for(int j=0;j<16;j++)r[j]+=b[k]*m->f5[k*16+j];
   for(int i=0;i<s;i++)for(int j=0;j<s;j++){
     byte* p=out+4*((y*s+i)*w*s+x*s+j);
     float d=r[i*s+j]*255.f-light(p);
     float ad=__builtin_fabsf(d);
     if(ad<1.3f)continue;
     d=(d>0?1.f:-1.f)*__builtin_fminf((ad-1.3f)*.92f,41.f);
     for(int c=0;c<3;c++)p[c]=round8(p[c]+d);
   }
 }
}
void upscale(byte *src, byte *out,int w,int h,int s,int y0,int y1){
 const Network *m=s==2?&m2:s==3?&m3:&m4;
 if(y0==0)for(int i=0;i<4;i++)readrow(i,src+clamp(i-2,h-1)*w*4,w);
 for(int y=y0;y<y1;y++){
   readrow(y+4,src+clamp(y+2,h-1)*w*4,w);
   layers12(m,w,y,src+4*y*w);
   if(y>0)layers345(m,out,w,h,y-1,s);
 }
 if(y1==h)layers345(m,out,w,h,h-1,s);
}
static float tone[3][W];
void sharpen(byte *out,int w,int h,float strength){
 if(w<3 || h<3 || strength<=0) return;
 for(int y=0;y<h;y++){
   for(int x=0;x<w;x++)tone[y%3][x]=light(out+4*(y*w+x));
   if(y<2)continue;
   float *a=tone[(y-2)%3],*b=tone[(y-1)%3],*c=tone[y%3];
   for(int x=1;x<w-1;x++){
     byte *p=out+4*((y-1)*w+x);
     if(p[3]!=255||p[-1]!=255||p[7]!=255||p[3-w*4]!=255||p[3+w*4]!=255)continue;
     float avg=((a[x-1]+a[x+1]+c[x-1]+c[x+1])+2*(a[x]+b[x-1]+b[x+1]+c[x])+4*b[x])*.0625f;
     float d=b[x]-avg,ad=__builtin_fabsf(d);
     if(ad<.9f)continue;
     d=(d>0?1.f:-1.f)*strength*__builtin_fminf(28.f,(ad-.9f)*2.3f);
     for(int j=0;j<3;j++)p[j]=round8(p[j]+d);
   }
 }
}
