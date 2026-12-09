package dev.cartelite.scanner;

import org.opencv.core.*;
import org.opencv.imgproc.Imgproc;
import java.util.*;

/** Geometry only: a quadrilateral can be card-shaped without being a collectible card. */
public final class CardQuadDetector {
  public static float[] detect(byte[] luminance, int width, int height) {
    return detect(luminance, width, height, null);
  }
  /** Preferred corners only select among valid observations; never return held geometry. */
  public static float[] detect(byte[] luminance, int width, int height, float[] preferred) {
    Mat gray = new Mat(height, width, CvType.CV_8UC1), edges = new Mat(), hierarchy = new Mat();
    List<MatOfPoint> contours = new ArrayList<>();
    try {
      gray.put(0, 0, luminance);
      Imgproc.GaussianBlur(gray, gray, new Size(5, 5), 0);
      Imgproc.Canny(gray, edges, 45, 120);
      Mat kernel = Imgproc.getStructuringElement(Imgproc.MORPH_RECT, new Size(3, 3));
      try { Imgproc.morphologyEx(edges, edges, Imgproc.MORPH_CLOSE, kernel); } finally { kernel.release(); }
      Imgproc.findContours(edges, contours, hierarchy, Imgproc.RETR_LIST, Imgproc.CHAIN_APPROX_SIMPLE);
      double best = 0, nearest = Double.POSITIVE_INFINITY; float[] result = null, continuous = null;
      for (MatOfPoint contour : contours) {
        double area = Math.abs(Imgproc.contourArea(contour));
        if (area < width * height * .06 || area > width * height * .92) continue;
        MatOfPoint2f curve = new MatOfPoint2f(contour.toArray()), approx = new MatOfPoint2f();
        try {
          Imgproc.approxPolyDP(curve, approx, .025 * Imgproc.arcLength(curve, true), true);
          Point[] p = approx.toArray();
          if (p.length != 4) continue;
          MatOfPoint polygon = new MatOfPoint(p);
          boolean convex; try { convex = Imgproc.isContourConvex(polygon); } finally { polygon.release(); }
          if (!convex) continue;
          float[] q = order(p);
          if (!acceptable(q, width, height)) continue;
          if (area > best) { best = area; result = q; }
          if (preferred != null && preferred.length == 8) {
            double distance = 0;
            for (int i=0;i<8;i++) distance = Math.max(distance, Math.abs(q[i]-preferred[i])/(i%2==0?width:height));
            if (distance < .06 && distance < nearest) { nearest = distance; continuous = q; }
          }
        } finally { curve.release(); approx.release(); }
      }
      return continuous != null ? continuous : result;
    } finally { for (Mat c : contours) c.release(); gray.release(); edges.release(); hierarchy.release(); }
  }
  private static float[] order(Point[] p) {
    double cx = 0, cy = 0; for (Point v : p) { cx += v.x / 4; cy += v.y / 4; }
    final double x = cx, y = cy;
    Arrays.sort(p, Comparator.comparingDouble(v -> Math.atan2(v.y-y,v.x-x)));
    int start = 0; for (int i=1;i<4;i++) if(p[i].x+p[i].y < p[start].x+p[start].y) start=i;
    float[] q = new float[8]; for(int i=0;i<4;i++){q[2*i]=(float)p[(start+i)%4].x;q[2*i+1]=(float)p[(start+i)%4].y;}
    return q;
  }
  static boolean acceptable(float[] q, int width, int height) {
    double[] sides = new double[4];
    for(int i=0;i<4;i++) {
      int j=(i+1)%4, k=(i+3)%4;
      if(q[2*i]<2 || q[2*i+1]<2 || q[2*i]>width-3 || q[2*i+1]>height-3) return false;
      double ax=q[2*j]-q[2*i], ay=q[2*j+1]-q[2*i+1], bx=q[2*k]-q[2*i], by=q[2*k+1]-q[2*i+1];
      sides[i]=Math.hypot(ax,ay);
      if(sides[i]<20 || Math.abs((ax*bx+ay*by)/(sides[i]*Math.hypot(bx,by)))>.65) return false;
    }
    double a=(sides[0]+sides[2])/2,b=(sides[1]+sides[3])/2,ratio=Math.min(a,b)/Math.max(a,b);
    return ratio>=.50 && ratio<=.88 && Math.min(sides[0],sides[2])/Math.max(sides[0],sides[2])>.50 && Math.min(sides[1],sides[3])/Math.max(sides[1],sides[3])>.50;
  }
}
