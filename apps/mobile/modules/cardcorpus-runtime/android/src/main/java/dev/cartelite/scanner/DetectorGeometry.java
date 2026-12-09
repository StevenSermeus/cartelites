package dev.cartelite.scanner;

import android.graphics.Bitmap;
import java.util.*;

/** QuadDet geometry from the pinned CardCorpus reference, Apache-2.0.
 * This stage detects quads; it does not identify a card or establish its language.
 */
public final class DetectorGeometry {
  public static final class Canvas {
    public final float[] tensor;
    public final int width, height;
    public final double gainX, gainY;
    Canvas(float[] tensor, int width, int height, double gainX, double gainY) {
      this.tensor=tensor; this.width=width; this.height=height; this.gainX=gainX; this.gainY=gainY;
    }
  }
  public static Canvas prepare(Bitmap image) {
    int w=image.getWidth(), h=image.getHeight();
    if(w <= 0 || h <= 0) throw new IllegalArgumentException("Invalid image dimensions");
    double gain=1280.0/Math.max(w,h);
    int nw=(int)Math.rint(w*gain), nh=(int)Math.rint(h*gain);
    if(nw < 1 || nh < 1) throw new IllegalArgumentException("Image aspect ratio unsupported");
    int cw=1280,ch=1280;
    if(nw<=960) { cw=960; ch=1280; }
    else if(nh<=960) { cw=1280; ch=960; }
    int[] pixels=new int[w*h]; image.getPixels(pixels,0,w,0,0,w,h);
    float[] data=new float[3*cw*ch]; Arrays.fill(data,114f/255f);
    for(int y=0;y<nh;y++) {
      double py=(y+.5)*h/nh-.5; int y0=(int)Math.floor(py); float wy=(float)(py-y0);
      if(y0<0) {y0=0;wy=0;} if(y0>=h-1) {y0=h-1;wy=0;} int y1=Math.min(y0+1,h-1);
      for(int x=0;x<nw;x++) {
        double px=(x+.5)*w/nw-.5; int x0=(int)Math.floor(px); float wx=(float)(px-x0);
        if(x0<0) {x0=0;wx=0;} if(x0>=w-1) {x0=w-1;wx=0;} int x1=Math.min(x0+1,w-1);
        int a=pixels[y0*w+x0], b=pixels[y0*w+x1], c=pixels[y1*w+x0], d=pixels[y1*w+x1];
        for(int channel=0;channel<3;channel++) {
          int shift=(2-channel)*8;
          float upper=((a>>shift)&255)+(((b>>shift)&255)-((a>>shift)&255))*wx;
          float lower=((c>>shift)&255)+(((d>>shift)&255)-((c>>shift)&255))*wx;
          float value=upper+(lower-upper)*wy;
          data[channel*cw*ch+y*cw+x]=(float)Math.floor((double)value+.5)/255f;
        }
      }
    }
    return new Canvas(data,cw,ch,(double)nw/w,(double)nh/h);
  }
  public static final class Quad {
    public final double score;
    public final double[][] points;
    Quad(double score,double[][] points) {this.score=score;this.points=points;}
  }
  private static float sigmoid(float value) {return (float)(1.0/(1.0+Math.exp(-(double)value)));}
  private static float[] peaks(float[] logits,int w,int h) {
    float[] scores=new float[w*h], result=new float[w*h];
    for(int i=0;i<scores.length;i++) scores[i]=sigmoid(logits[i]);
    for(int y=0;y<h;y++) for(int x=0;x<w;x++) {
      float maximum=0;
      for(int yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)
        for(int xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++) maximum=Math.max(maximum,scores[yy*w+xx]);
      if(scores[y*w+x]==maximum) result[y*w+x]=maximum;
    }
    return result;
  }
  public static List<Quad> decode(List<TensorRunner.Output> outputs, Canvas canvas, double threshold) {
    Map<String,TensorRunner.Output> named=new HashMap<>();
    for(TensorRunner.Output output:outputs) named.put(output.name,output);
    TensorRunner.Output heat=named.get("out0"),reg=named.get("out1"),corner=named.get("out2");
    if(heat==null||reg==null||corner==null) throw new IllegalArgumentException("Detector outputs missing");
    int h=(int)heat.shape[2],w=(int)heat.shape[3],n=w*h;
    if(heat.values.length!=n||reg.values.length!=11*n||corner.values.length!=3*n) throw new IllegalArgumentException("Detector output shape mismatch");
    float[] scores=peaks(heat.values,w,h), cornerScores=peaks(corner.values,w,h);
    List<Integer> centers=new ArrayList<>(), corners=new ArrayList<>();
    for(int i=0;i<n;i++) {if(scores[i]>threshold)centers.add(i);if(cornerScores[i]>.1)corners.add(i);}
    centers.sort((a,b)-> {int compare=Float.compare(scores[b],scores[a]);return compare!=0?compare:Integer.compare(a,b);});
    List<Quad> found=new ArrayList<>();
    for(int i:centers.subList(0,Math.min(300,centers.size()))) {
      double cx=(i%w+.5+reg.values[i])*4,cy=(i/w+.5+reg.values[n+i])*4;
      double size=Math.exp(Math.max(-4,Math.min(8,reg.values[2*n+i])))*4;
      double[][] points=new double[4][2];
      for(int k=0;k<4;k++) {
        double x=cx+reg.values[(3+2*k)*n+i]*size,y=cy+reg.values[(4+2*k)*n+i]*size;
        int best=-1;
        for(int j:corners) {
          double px=(j%w+.5+corner.values[n+j])*4,py=(j/w+.5+corner.values[2*n+j])*4;
          if(Math.hypot(px-x,py-y)<=.08*size && (best<0||cornerScores[j]>cornerScores[best])) best=j;
        }
        if(best>=0) {x=(best%w+.5+corner.values[n+best])*4;y=(best/w+.5+corner.values[2*n+best])*4;}
        points[k][0]=x/canvas.gainX;points[k][1]=y/canvas.gainY;
      }
      found.add(new Quad(scores[i],points));
    }
    return found;
  }
}
