package dev.cartelite.scanner;

import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.json.*;
import java.io.*;
import java.nio.*;
import java.nio.file.Files;
import java.util.*;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class ModelParityTest {
  private File copy(String asset) throws Exception {
    File root = InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();
    File out = new File(root, asset); out.getParentFile().mkdirs();
    try (InputStream input = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(asset);
         OutputStream output = new FileOutputStream(out)) { byte[] chunk = new byte[65536]; int length; while ((length = input.read(chunk)) != -1) output.write(chunk, 0, length); }
    return out;
  }
  private float[] floats(File path) throws Exception {
    FloatBuffer buffer = ByteBuffer.wrap(Files.readAllBytes(path.toPath())).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();
    float[] values = new float[buffer.remaining()]; buffer.get(values); return values;
  }
  @Test public void photoPreprocessingAndQuadsMatchReference() throws Exception {
    android.graphics.Bitmap image = android.graphics.BitmapFactory.decodeFile(copy("fixtures/source.png").getPath());
    assertNotNull(image);
    DetectorGeometry.Canvas canvas = DetectorGeometry.prepare(image);
    JSONArray fixtures = new JSONArray(new String(Files.readAllBytes(copy("fixtures/manifest.json").toPath()), java.nio.charset.StandardCharsets.UTF_8));
    JSONObject detector = null;
    for(int i=0;i<fixtures.length();i++) if(fixtures.getJSONObject(i).getString("model").startsWith("detector-")) detector=fixtures.getJSONObject(i);
    assertNotNull(detector);
    float[] expected = floats(copy("fixtures/"+detector.getString("input")));
    assertEquals(expected.length,canvas.tensor.length);
    int differing=0;
    for(int i=0;i<expected.length;i++) {
      double error=Math.abs(expected[i]-canvas.tensor[i]);
      assertTrue("Resampling error at "+i,error<=1.0001/255);
      if(error>1e-6) differing++;
    }
    assertTrue("Too many different pixels: "+differing,differing<expected.length*.001);
    File nativeInput=new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir(),"native-photo.f32");
    TensorRunner.write(nativeInput,canvas.tensor);
    List<TensorRunner.Output> outputs=TensorRunner.run(copy("models/"+detector.getString("model")),nativeInput,new long[]{1,3,canvas.height,canvas.width},"x");
    List<DetectorGeometry.Quad> quads=DetectorGeometry.decode(outputs,canvas,.2);
    JSONArray golden=new JSONArray(new String(Files.readAllBytes(copy("fixtures/detector-quads.json").toPath()),java.nio.charset.StandardCharsets.UTF_8));
    assertEquals(golden.length(),quads.size());
    for(int i=0;i<golden.length();i++) {
      JSONArray points=golden.getJSONObject(i).getJSONArray("points");
      for(int k=0;k<4;k++) for(int axis=0;axis<2;axis++)
        assertEquals("Quad "+i,points.getJSONArray(k).getDouble(axis),quads.get(i).points[k][axis],.1);
    }
    image.recycle();
  }
  @Test public void allSixModelsMatchDesktopOnnx() throws Exception {
    JSONArray fixtures = new JSONArray(new String(Files.readAllBytes(copy("fixtures/manifest.json").toPath()), java.nio.charset.StandardCharsets.UTF_8));
    assertEquals(6, fixtures.length());
    JSONArray report = new JSONArray();
    for (int i = 0; i < fixtures.length(); i++) {
      JSONObject fixture = fixtures.getJSONObject(i);
      JSONArray dims = fixture.getJSONArray("shape"); long[] shape = new long[dims.length()];
      for (int j = 0; j < shape.length; j++) shape[j] = dims.getLong(j);
      File model = copy("models/" + fixture.getString("model"));
      File input = copy("fixtures/" + fixture.getString("input"));
      long start = System.nanoTime();
      List<TensorRunner.Output> outputs = TensorRunner.run(model, input, shape, fixture.getString("inputName"));
      double milliseconds = (System.nanoTime() - start) / 1e6;
      JSONArray expected = fixture.getJSONArray("outputs"); assertEquals(expected.length(), outputs.size());
      JSONArray checks = new JSONArray();
      for (TensorRunner.Output output : outputs) {
        JSONObject spec = null;
        for (int k = 0; k < expected.length(); k++) if (expected.getJSONObject(k).getString("name").equals(output.name)) spec = expected.getJSONObject(k);
        assertNotNull(output.name, spec);
        float[] reference = floats(copy("fixtures/" + spec.getString("file")));
        assertEquals(reference.length, output.values.length);
        JSONArray expectedShape = spec.getJSONArray("shape");
        assertEquals(expectedShape.length(), output.shape.length);
        for (int k = 0; k < output.shape.length; k++) assertEquals(expectedShape.getLong(k), output.shape[k]);
        double dot = 0, aa = 0, bb = 0, maxError = 0;
        for (int k = 0; k < reference.length; k++) {
          double a = reference[k], b = output.values[k];
          assertTrue(Double.isFinite(b));
          dot += a*b; aa += a*a; bb += b*b; maxError = Math.max(maxError, Math.abs(a-b));
        }
        double cosine = dot / Math.max(1e-30, Math.sqrt(aa * bb));
        assertTrue(fixture.getString("model") + ": " + output.name + " cosine=" + cosine,
          maxError < 1e-5 || cosine > 0.9999);
        checks.put(new JSONObject().put("name", output.name).put("cosine", cosine).put("maxAbsError", maxError));
      }
      report.put(new JSONObject().put("model", fixture.getString("model")).put("loadAndRunMs", milliseconds).put("outputs", checks));
      model.delete(); input.delete();
    }
    File reportFile = new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir(), "native-parity.json");
    android.util.Log.i("CardCorpusParity", report.toString());
    Files.write(reportFile.toPath(), report.toString(2).getBytes(java.nio.charset.StandardCharsets.UTF_8));
  }
}
