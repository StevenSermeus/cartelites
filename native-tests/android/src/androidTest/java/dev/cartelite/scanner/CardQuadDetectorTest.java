package dev.cartelite.scanner;

import android.graphics.Matrix;
import android.util.Size;
import androidx.camera.view.transform.CoordinateTransform;
import androidx.camera.view.transform.OutputTransform;
import org.junit.Test;
import static org.junit.Assert.*;
import org.opencv.android.OpenCVLoader;
import org.opencv.core.*;
import org.opencv.imgproc.Imgproc;

public class CardQuadDetectorTest {
  @Test public void actualEdgesFindCardAndRejectEmptyAndSquare() {
    assertTrue(OpenCVLoader.initLocal());
    Mat image=new Mat(480,640,CvType.CV_8UC1,new Scalar(25));
    try {
      byte[] pixels=new byte[640*480]; image.get(0,0,pixels);
      assertNull(CardQuadDetector.detect(pixels,640,480));
      MatOfPoint card=new MatOfPoint(new Point(200,60),new Point(440,80),new Point(420,420),new Point(180,400));
      try { Imgproc.fillConvexPoly(image,card,new Scalar(220)); } finally { card.release(); }
      image.get(0,0,pixels);
      float[] found=CardQuadDetector.detect(pixels,640,480); assertNotNull(found);
      assertEquals(200,found[0],8); assertEquals(60,found[1],8);
      image.setTo(new Scalar(25)); Imgproc.rectangle(image,new Point(180,100),new Point(460,380),new Scalar(220),-1);
      image.get(0,0,pixels); assertNull(CardQuadDetector.detect(pixels,640,480));
    } finally { image.release(); }
  }
  @Test public void continuityPrefersFreshNearbyCardAndNeverHoldsMissingEdges() {
    assertTrue(OpenCVLoader.initLocal());
    Mat image=new Mat(480,640,CvType.CV_8UC1,new Scalar(25));
    try {
      byte[] pixels=new byte[640*480];
      Imgproc.rectangle(image,new Point(45,90),new Point(220,350),new Scalar(220),-1);
      image.get(0,0,pixels);
      float[] tracked=CardQuadDetector.detect(pixels,640,480); assertNotNull(tracked);
      Imgproc.rectangle(image,new Point(340,45),new Point(580,410),new Scalar(220),-1);
      image.get(0,0,pixels);
      assertTrue(CardQuadDetector.detect(pixels,640,480)[0]>300);
      assertTrue(CardQuadDetector.detect(pixels,640,480,tracked)[0]<100);
      image.setTo(new Scalar(25)); image.get(0,0,pixels);
      assertNull(CardQuadDetector.detect(pixels,640,480,tracked));
      // A stale preference cannot invent a card or prevent reacquisition elsewhere.
      Imgproc.rectangle(image,new Point(340,45),new Point(580,410),new Scalar(220),-1);
      image.get(0,0,pixels);
      assertTrue(CardQuadDetector.detect(pixels,640,480,tracked)[0]>300);
    } finally { image.release(); }
  }
  @Test public void cameraXTransformAppliesRotationAndAspectFill() {
    // Raw 640x480 analysis -> 480x640 upright -> 300x600 fill-center (scale .9375, horizontal crop75).
    Matrix source=new Matrix(); source.setValues(new float[]{320,0,320,0,240,240,0,0,1});
    Matrix rawToView=new Matrix(); rawToView.setValues(new float[]{0,-.9375f,375,.9375f,0,0,0,0,1});
    Matrix target=new Matrix(); target.setConcat(rawToView,source);
    CoordinateTransform transform=new CoordinateTransform(new OutputTransform(source,new Size(640,480)),new OutputTransform(target,new Size(640,480)));
    float[] points={320,240,160,160}; transform.mapPoints(points);
    assertArrayEquals(new float[]{150,300,225,150},points,.001f);
  }
  @Test public void severePerspectiveAndBorderClippingRejected() {
    assertFalse(CardQuadDetector.acceptable(new float[]{0,0,240,0,240,340,0,340},640,480));
    assertFalse(CardQuadDetector.acceptable(new float[]{100,100,500,110,310,130,290,400},640,480));
  }
}
