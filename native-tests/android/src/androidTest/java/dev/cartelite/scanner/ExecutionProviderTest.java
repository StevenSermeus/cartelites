package dev.cartelite.scanner;

import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.json.*;
import java.io.*;
import java.nio.*;
import java.nio.file.Files;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static org.junit.Assert.*;

@RunWith(AndroidJUnit4.class)
public class ExecutionProviderTest {
  private File copy(String asset) throws Exception {
    File root=InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();
    File file=new File(root,asset);file.getParentFile().mkdirs();
    if(!file.exists())try(InputStream input=InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(asset);OutputStream output=new FileOutputStream(file)) {
      byte[] chunk=new byte[65536];int count;while((count=input.read(chunk))!=-1)output.write(chunk,0,count);
    }
    return file;
  }
  private static JSONArray compare(List<TensorRunner.Output> expected,List<TensorRunner.Output> actual) throws Exception {
    assertEquals(expected.size(),actual.size());JSONArray report=new JSONArray();
    for(int i=0;i<expected.size();i++) {
      TensorRunner.Output a=expected.get(i),b=actual.get(i);assertEquals(a.name,b.name);assertArrayEquals(a.shape,b.shape);assertEquals(a.values.length,b.values.length);
      double dot=0,aa=0,bb=0,error=0;for(int j=0;j<a.values.length;j++){double x=a.values[j],y=b.values[j];assertTrue(Double.isFinite(y));dot+=x*y;aa+=x*x;bb+=y*y;error=Math.max(error,Math.abs(x-y));}
      double cosine=dot/Math.max(1e-30,Math.sqrt(aa*bb));
      assertTrue(a.name+" maxError="+error+" cosine="+cosine,error<1e-5||cosine>.9999);
      report.put(new JSONObject().put("name",a.name).put("cosine",cosine).put("maxAbsError",error));
    }
    return report;
  }
  @SuppressWarnings("unchecked")
  private static Map<String,Object> diagnostic() {
    List<Map<String,Object>> records=(List<Map<String,Object>>)TensorRunner.getExecutionDiagnostics().get("models");
    assertEquals(1,records.size());return records.get(0);
  }
  private void checkpoint(JSONObject report, String name, String stage) throws Exception {
    report.put("stage",stage).put("pid",android.os.Process.myPid()).put("updatedAtMs",System.currentTimeMillis());
    report.put("javaHeapUsedBytes",Runtime.getRuntime().totalMemory()-Runtime.getRuntime().freeMemory());
    report.put("nativeHeapAllocatedBytes",android.os.Debug.getNativeHeapAllocatedSize());
    File root=InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir();
    File destination=new File(root,name),temporary=new File(root,name+".tmp");
    try(FileOutputStream output=new FileOutputStream(temporary)){output.write(report.toString(2).getBytes(StandardCharsets.UTF_8));output.getFD().sync();}
    if(!temporary.renameTo(destination))throw new IOException("Cannot publish benchmark checkpoint");
    android.util.Log.i("CardCorpusBounded",name+" "+stage+" pid="+android.os.Process.myPid());
  }
  private JSONArray compareFixture(JSONObject fixture,List<TensorRunner.Output> outputs) throws Exception {
    JSONArray expected=fixture.getJSONArray("outputs"),checks=new JSONArray();assertEquals(expected.length(),outputs.size());
    for(TensorRunner.Output output:outputs){JSONObject spec=null;for(int k=0;k<expected.length();k++)if(expected.getJSONObject(k).getString("name").equals(output.name))spec=expected.getJSONObject(k);assertNotNull(spec);
      File golden=copy("fixtures/"+spec.getString("file"));JSONArray dimensions=spec.getJSONArray("shape");assertEquals(dimensions.length(),output.shape.length);for(int k=0;k<output.shape.length;k++)assertEquals(dimensions.getLong(k),output.shape[k]);
      assertEquals(golden.length(),output.values.length*4L);double dot=0,aa=0,bb=0,error=0;int index=0;
      try(InputStream input=new BufferedInputStream(new FileInputStream(golden))){byte[] chunk=new byte[16384];int count;while((count=input.read(chunk))!=-1){assertEquals(0,count%4);FloatBuffer reference=ByteBuffer.wrap(chunk,0,count).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer();while(reference.hasRemaining()){double x=reference.get(),y=output.values[index++];assertTrue(Double.isFinite(y));dot+=x*y;aa+=x*x;bb+=y*y;error=Math.max(error,Math.abs(x-y));}}}
      double cosine=dot/Math.max(1e-30,Math.sqrt(aa*bb));assertTrue(output.name+" maxError="+error+" cosine="+cosine,error<1e-5||cosine>.9999);checks.put(new JSONObject().put("name",output.name).put("cosine",cosine).put("maxAbsError",error));
    }return checks;
  }
  private JSONObject measuredRun(JSONObject fixture,File model,File input,long[] shape) throws Exception {
    long start=System.nanoTime();List<TensorRunner.Output> outputs=TensorRunner.run(model,input,shape,fixture.getString("inputName"));double elapsed=(System.nanoTime()-start)/1e6;
    return new JSONObject().put("elapsedMs",elapsed).put("outputs",compareFixture(fixture,outputs)).put("diagnostics",new JSONObject(diagnostic()));
  }
  /** One model/mode per instrumentation process prevents old CPU+NNAPI arenas and
   * four full output copies from inflating a low-memory phone benchmark. */
  @Test public void singleModelSingleMode() throws Exception {
    android.os.Bundle args=InstrumentationRegistry.getArguments();String prefix=args.getString("fixture"),mode=args.getString("executionMode");
    org.junit.Assume.assumeTrue("Provide fixture and executionMode for isolated device probe",prefix!=null&&mode!=null);
    assertTrue(prefix.matches("[a-z-]+"));assertTrue(Arrays.asList("cpu","accelerated").contains(mode));
    JSONObject report=new JSONObject().put("device",android.os.Build.MODEL).put("sdk",android.os.Build.VERSION.SDK_INT).put("fixture",prefix).put("mode",mode).put("status","running");String name="execution-"+prefix+"-"+mode+".json";
    checkpoint(report,name,"starting");
    try {
      JSONArray fixtures=new JSONArray(new String(Files.readAllBytes(copy("fixtures/manifest.json").toPath()),StandardCharsets.UTF_8));JSONObject fixture=null;for(int i=0;i<fixtures.length();i++)if(fixtures.getJSONObject(i).getString("model").startsWith(prefix))fixture=fixtures.getJSONObject(i);assertNotNull("Unknown fixture",fixture);
      File model=copy("models/"+fixture.getString("model")),input=copy("fixtures/"+fixture.getString("input"));JSONArray dimensions=fixture.getJSONArray("shape");long[] shape=new long[dimensions.length()];for(int i=0;i<shape.length;i++)shape[i]=dimensions.getLong(i);report.put("model",model.getName()).put("shape",dimensions);
      TensorRunner.configureExecution(mode);TensorRunner.clearSessions();checkpoint(report,name,"cold-started");
      report.put("cold",measuredRun(fixture,model,input,shape));checkpoint(report,name,"cold-complete");
      System.gc();checkpoint(report,name,"warm-started");
      report.put("warm",measuredRun(fixture,model,input,shape));report.put("status","passed");checkpoint(report,name,"complete");
    } catch(Throwable failure) {report.put("status","failed").put("error",failure.toString());checkpoint(report,name,"failed");throw failure;}
    finally {TensorRunner.configureExecution("cpu");TensorRunner.clearSessions();}
  }
  @Test public void sixModelsCompareCpuAndRequestedHardwareWithWarmReuse() throws Exception {
    JSONArray fixtures=new JSONArray(new String(Files.readAllBytes(copy("fixtures/manifest.json").toPath()),StandardCharsets.UTF_8));
    JSONArray results=new JSONArray();assertEquals(6,fixtures.length());
    try {
      for(int i=0;i<fixtures.length();i++) {
        JSONObject fixture=fixtures.getJSONObject(i);File model=copy("models/"+fixture.getString("model")),input=copy("fixtures/"+fixture.getString("input"));
        JSONArray dimensions=fixture.getJSONArray("shape");long[] shape=new long[dimensions.length()];for(int j=0;j<shape.length;j++)shape[j]=dimensions.getLong(j);
        String inputName=fixture.getString("inputName");
        TensorRunner.configureExecution("cpu");TensorRunner.clearSessions();
        long start=System.nanoTime();List<TensorRunner.Output> cpu=TensorRunner.run(model,input,shape,inputName);double cpuCold=(System.nanoTime()-start)/1e6;
        start=System.nanoTime();List<TensorRunner.Output> warmCpu=TensorRunner.run(model,input,shape,inputName);double cpuWarm=(System.nanoTime()-start)/1e6;
        compare(cpu,warmCpu);Map<String,Object> cpuDiagnostics=diagnostic();assertEquals(true,cpuDiagnostics.get("cacheHit"));assertEquals("cpu",cpuDiagnostics.get("effectiveProvider"));assertEquals(false,cpuDiagnostics.get("hardwareAccelerationObserved"));
        TensorRunner.configureExecution("accelerated");
        start=System.nanoTime();List<TensorRunner.Output> accelerated=TensorRunner.run(model,input,shape,inputName);double accelCold=(System.nanoTime()-start)/1e6;
        start=System.nanoTime();List<TensorRunner.Output> warmAccelerated=TensorRunner.run(model,input,shape,inputName);double accelWarm=(System.nanoTime()-start)/1e6;
        Map<String,Object> accelDiagnostics=diagnostic();assertEquals(true,accelDiagnostics.get("cacheHit"));
        if(!Boolean.TRUE.equals(accelDiagnostics.get("hardwareAccelerationObserved")))assertTrue("No hardware evidence must carry fallback diagnostic",accelDiagnostics.containsKey("fallbackReason")||accelDiagnostics.containsKey("hardwarePlacementNote"));
        JSONObject row=new JSONObject().put("model",model.getName()).put("cpuColdMs",cpuCold).put("cpuWarmMs",cpuWarm).put("acceleratedColdMs",accelCold).put("acceleratedWarmMs",accelWarm)
          .put("coldParity",compare(cpu,accelerated)).put("warmParity",compare(cpu,warmAccelerated)).put("cpuDiagnostics",new JSONObject(cpuDiagnostics)).put("acceleratedDiagnostics",new JSONObject(accelDiagnostics));
        results.put(row);
      }
      JSONObject report=new JSONObject().put("device",android.os.Build.MODEL).put("sdk",android.os.Build.VERSION.SDK_INT).put("abi",Arrays.toString(android.os.Build.SUPPORTED_ABIS)).put("availableProviders",new JSONArray((java.util.Collection<?>)TensorRunner.getExecutionDiagnostics().get("availableProviders"))).put("emulator",TensorRunner.getExecutionDiagnostics().get("emulator")).put("models",results);
      File destination=new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir(),"execution-provider-parity.json");Files.write(destination.toPath(),report.toString(2).getBytes(StandardCharsets.UTF_8));
      String encoded=report.toString();int parts=(encoded.length()+2999)/3000;
      for(int offset=0;offset<encoded.length();offset+=3000)android.util.Log.i("CardCorpusAccelReport",(offset/3000)+"/"+parts+" "+encoded.substring(offset,Math.min(encoded.length(),offset+3000)));
    } finally {TensorRunner.configureExecution("cpu");TensorRunner.clearSessions();}
  }
  @Test public void failedProviderSessionDoesNotLeakProfiles() throws Exception {
    File root=InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();
    File model=new File(root,"invalid-model.onnx"),input=new File(root,"invalid-model-input.f32");
    Files.write(model.toPath(),new byte[]{1,2,3,4});TensorRunner.write(input,new float[]{1});
    Set<String> before=new HashSet<>(Arrays.asList(root.list((folder,name)->name.startsWith("ort-profile-"))));
    TensorRunner.configureExecution("accelerated");TensorRunner.clearSessions();
    try {TensorRunner.run(model,input,new long[]{1},"x");fail("Invalid model accepted");}catch(ai.onnxruntime.OrtException expected){}
    assertEquals(0,TensorRunner.getExecutionDiagnostics().get("cachedSessions"));
    Set<String> after=new HashSet<>(Arrays.asList(root.list((folder,name)->name.startsWith("ort-profile-"))));assertEquals(before,after);
    TensorRunner.configureExecution("cpu");model.delete();input.delete();
  }
  @Test public void replacingModelMetadataInvalidatesWarmSession() throws Exception {
    JSONArray fixtures=new JSONArray(new String(Files.readAllBytes(copy("fixtures/manifest.json").toPath()),StandardCharsets.UTF_8));JSONObject fixture=fixtures.getJSONObject(0);
    File model=copy("models/"+fixture.getString("model")),input=copy("fixtures/"+fixture.getString("input"));JSONArray dimensions=fixture.getJSONArray("shape");long[] shape=new long[dimensions.length()];for(int i=0;i<shape.length;i++)shape[i]=dimensions.getLong(i);
    TensorRunner.configureExecution("accelerated");TensorRunner.configureExecution("cpu");
    TensorRunner.run(model,input,shape,fixture.getString("inputName"));TensorRunner.run(model,input,shape,fixture.getString("inputName"));assertEquals(true,diagnostic().get("cacheHit"));
    assertTrue(model.setLastModified(model.lastModified()+2000));TensorRunner.run(model,input,shape,fixture.getString("inputName"));assertEquals(false,diagnostic().get("cacheHit"));
    assertTrue(((Number)TensorRunner.getExecutionDiagnostics().get("cachedSessions")).intValue()<=2);TensorRunner.clearSessions();
  }
  @Test public void unsafeDeviceDetectorPolicyIsNarrowAndCoversCanvasRotations() {
    String detector="detector-a6d67bdfd6ce774f-v1.onnx";
    for(long[] shape:new long[][]{{1,3,1280,960},{1,3,960,1280},{1,3,1280,1280}})assertTrue(AndroidExecutionPolicy.nnapiFallbackReason(detector,shape,29,"SM-A505FN",true).contains("SIGKILL"));
    assertNull(AndroidExecutionPolicy.nnapiFallbackReason(detector,new long[]{1,3,1280,960},36,"sdk_gphone64_x86_64",true));
    assertNull(AndroidExecutionPolicy.nnapiFallbackReason("matcher-16835719c1e117ec-v1.onnx",new long[]{1,3,224,224},29,"SM-A505FN",true));
    assertNull(AndroidExecutionPolicy.nnapiFallbackReason(detector,new long[]{1,3,640,480},29,"SM-A505FN",true));
    assertTrue(AndroidExecutionPolicy.nnapiFallbackReason(detector,new long[]{1,3,1280,960},28,"older-device",true).contains("API 29"));
  }
  @Test public void invalidModeDoesNotMutateExecutionConfiguration() throws Exception {
    TensorRunner.configureExecution("cpu");try{TensorRunner.configureExecution("gpu");fail("Invalid mode accepted");}catch(IllegalArgumentException expected){}
    assertEquals("cpu",TensorRunner.getExecutionDiagnostics().get("mode"));
  }
}
