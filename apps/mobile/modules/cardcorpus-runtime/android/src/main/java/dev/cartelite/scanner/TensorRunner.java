package dev.cartelite.scanner;

import ai.onnxruntime.*;
import java.io.*;
import java.nio.*;
import java.nio.file.Files;
import java.util.*;

/** File-based float32 inference. Tensors remain native; no image or tensor crosses JS. */
public final class TensorRunner {
  private static final OrtEnvironment ENV = OrtEnvironment.getEnvironment();
  public static final class Output {
    public final String name;
    public final long[] shape;
    public final float[] values;
    Output(String name, long[] shape, float[] values) { this.name = name; this.shape = shape; this.values = values; }
  }
  private static String executionMode = "cpu";
  // A photo scan alternates six networks per card; fewer slots recreate sessions on every card.
  private static final int MAX_SESSIONS = 8;
  private static final long MODEL_BUDGET = 512L * 1024 * 1024;
  private static final int THREADS = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors()));
  private static final LinkedHashMap<String, SessionEntry> SESSIONS = new LinkedHashMap<>(4, .75f, true);
  private static final LinkedHashMap<String, Map<String,Object>> DIAGNOSTICS = new LinkedHashMap<>();
  private static final class SessionEntry {
    final OrtSession session;
    final String model, registeredProvider, profilePrefix;
    final long bytes;
    final double loadMs;
    boolean profiled = false;
    int runs = 0;
    String fallbackReason;
    String effectiveProvider = "unknown";
    final Map<String,Integer> providerEvents = new LinkedHashMap<>();
    SessionEntry(OrtSession session, File model, String provider, long bytes, double loadMs, String reason, String profilePrefix) {
      this.session=session;this.model=model.getName();this.registeredProvider=provider;this.bytes=bytes;this.loadMs=loadMs;this.fallbackReason=reason;this.profilePrefix=profilePrefix;
    }
  }
  public static synchronized void configureExecution(String mode) throws OrtException {
    if (!Arrays.asList("cpu","accelerated","auto").contains(mode)) throw new IllegalArgumentException("Execution mode must be cpu, accelerated or auto");
    if (!executionMode.equals(mode)) { clearSessions(); DIAGNOSTICS.clear(); executionMode=mode; }
  }
  public static synchronized void clearSessions() throws OrtException {
    OrtException failure=null;
    for (SessionEntry entry:SESSIONS.values()) try { closeEntry(entry); } catch(OrtException e) { failure=e; }
    SESSIONS.clear();
    if(failure!=null)throw failure;
  }
  public static synchronized Map<String,Object> getExecutionDiagnostics() {
    Map<String,Object> result=new LinkedHashMap<>();
    result.put("platform","android");result.put("mode",executionMode);
    result.put("autoPolicy","prefer-nnapi-with-cpu-fallback; not a speed selector");
    result.put("emulator",android.os.Build.HARDWARE.contains("ranchu")||android.os.Build.HARDWARE.contains("goldfish")||android.os.Build.PRODUCT.startsWith("sdk_"));
    List<String> providers=new ArrayList<>();for(OrtProvider provider:OrtEnvironment.getAvailableProviders())providers.add(provider.getName());
    result.put("availableProviders",providers);result.put("cachedSessions",SESSIONS.size());
    result.put("cacheLimit",MAX_SESSIONS);result.put("cacheModelBytesLimit",MODEL_BUDGET);
    result.put("models",new ArrayList<>(DIAGNOSTICS.values()));
    return result;
  }
  private static SessionEntry create(File model, File profileFolder, long[] shape, boolean accelerated, String fallbackReason) throws Exception {
    long start=System.nanoTime();
    File prefix=new File(profileFolder,"ort-profile-"+UUID.randomUUID());
    try(OrtSession.SessionOptions options=new OrtSession.SessionOptions()) {
      options.setIntraOpNumThreads(THREADS);options.setInterOpNumThreads(1);
      options.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT);
      // Fixed input dimensions allow NNAPI to compile dynamic-exported networks.
      // The session key includes this shape, so a different photo canvas/batch never reuses it.
      if(shape.length==4) {
        options.setSymbolicDimensionValue("batch",shape[0]);
        options.setSymbolicDimensionValue("height",shape[2]);
        options.setSymbolicDimensionValue("width",shape[3]);
      }
      if(accelerated) options.addNnapi(java.util.EnumSet.of(ai.onnxruntime.providers.NNAPIFlags.CPU_DISABLED));
      // Provider evidence matters only when NNAPI was requested; CPU sessions skip profiling overhead.
      boolean profiled=!executionMode.equals("cpu");
      if(profiled) options.enableProfiling(prefix.getPath());
      OrtSession session=ENV.createSession(model.getCanonicalPath(),options);
      SessionEntry entry=new SessionEntry(session,model,accelerated?"nnapi":"cpu",model.length(),(System.nanoTime()-start)/1e6,fallbackReason,prefix.getPath());
      if(!profiled) { entry.profiled=true; entry.effectiveProvider="cpu"; }
      return entry;
    } catch(Exception failure) { deleteProfiles(prefix.getPath()); throw failure; }
  }
  private static void deleteProfiles(String prefixPath) {
    File prefix=new File(prefixPath),parent=prefix.getParentFile();
    File[] files=parent==null?null:parent.listFiles((directory,name)->name.startsWith(prefix.getName())&&name.endsWith(".json"));
    if(files!=null)for(File file:files)file.delete();
  }
  private static void closeEntry(SessionEntry entry) throws OrtException {
    try { if(!entry.profiled) try { String path=entry.session.endProfiling();new File(path).delete(); } catch(OrtException ignored) {} }
    finally { try { entry.session.close(); } finally { deleteProfiles(entry.profilePrefix); } }
  }
  private static void makeRoom(long newBytes) throws OrtException {
    long total=0;for(SessionEntry entry:SESSIONS.values())total+=entry.bytes;
    while(!SESSIONS.isEmpty()&&(SESSIONS.size()>=MAX_SESSIONS||total+newBytes>MODEL_BUDGET)) {
      String oldest=SESSIONS.keySet().iterator().next();SessionEntry entry=SESSIONS.remove(oldest);total-=entry.bytes;closeEntry(entry);
    }
  }
  private static void profile(SessionEntry entry) {
    if(entry.profiled)return;entry.profiled=true;
    File report=null;
    try {
      String path=entry.session.endProfiling();report=new File(path);
      if(!report.isFile()||report.length()>16L*1024*1024)throw new IOException("Execution profile unavailable or too large");
      org.json.JSONArray events=new org.json.JSONArray(new String(Files.readAllBytes(report.toPath()),java.nio.charset.StandardCharsets.UTF_8));
      for(int i=0;i<events.length();i++) {
        org.json.JSONObject event=events.getJSONObject(i),args=event.optJSONObject("args");
        if(args==null)continue;String provider=args.optString("provider","");if(provider.isEmpty())continue;
        entry.providerEvents.put(provider,entry.providerEvents.getOrDefault(provider,0)+1);
      }
      boolean nnapi=entry.providerEvents.getOrDefault("NnapiExecutionProvider",0)>0;
      boolean cpu=entry.providerEvents.getOrDefault("CPUExecutionProvider",0)>0;
      entry.effectiveProvider=nnapi?(cpu?"mixed":"nnapi"):(cpu?"cpu":"unknown");
      if(entry.registeredProvider.equals("nnapi")&&!nnapi&&cpu&&entry.fallbackReason==null)
        entry.fallbackReason="No NNAPI hardware kernels observed; ONNX Runtime CPU kernels executed the graph";
    } catch(Exception failure) {
      entry.effectiveProvider="unknown";
      if(entry.fallbackReason==null)entry.fallbackReason="Provider execution could not be verified: "+failure.getMessage();
    } finally { if(report!=null)report.delete();deleteProfiles(entry.profilePrefix); }
  }
  private static List<Output> execute(SessionEntry entry, ByteBuffer data, long[] shape, String inputName) throws Exception {
    data.rewind();
    try(OnnxTensor tensor=OnnxTensor.createTensor(ENV,data.asFloatBuffer(),shape);
        OrtSession.Result result=entry.session.run(Collections.singletonMap(inputName,tensor))) {
      List<Output> outputs=new ArrayList<>();
      for(Map.Entry<String,OnnxValue> item:result) {
        if(!(item.getValue() instanceof OnnxTensor))throw new IllegalStateException("Non-tensor output");
        OnnxTensor out=(OnnxTensor)item.getValue();
        if(out.getInfo().type!=OnnxJavaType.FLOAT)throw new IllegalStateException("Non-float output");
        FloatBuffer buffer=out.getFloatBuffer();float[] values=new float[buffer.remaining()];buffer.get(values);
        for(float value:values)if(!Float.isFinite(value))throw new IllegalStateException("Non-finite model output");
        outputs.add(new Output(item.getKey(),out.getInfo().getShape(),values));
      }
      return outputs;
    }
  }
  public static synchronized List<Output> run(File model, File input, long[] shape, String inputName) throws Exception {
    if(shape.length==0)throw new IllegalArgumentException("Empty tensor shape");
    long count=1;
    for(long size:shape){if(size<=0)throw new IllegalArgumentException("Invalid shape");count=Math.multiplyExact(count,size);}
    if(count>16000000||input.length()!=count*4)throw new IllegalArgumentException("Invalid tensor length");
    long totalStart=System.nanoTime();
    // Read straight into the tensor's direct storage: no second tensor-sized
    // Java heap array (up to 64 MB for the bounded production reader batches).
    ByteBuffer data=ByteBuffer.allocateDirect(Math.toIntExact(count*4)).order(ByteOrder.LITTLE_ENDIAN);
    try(java.nio.channels.FileChannel channel=new FileInputStream(input).getChannel()) {
      while(data.hasRemaining()) if(channel.read(data)<0)throw new IOException("Truncated input tensor");
      if(channel.size()!=count*4)throw new IOException("Input tensor length changed");
    }
    data.rewind();
    double inputReadMs=(System.nanoTime()-totalStart)/1e6;
    long sessionStart=System.nanoTime();
    String key=model.getCanonicalPath()+":"+model.length()+":"+model.lastModified()+":"+Arrays.toString(shape)+":"+inputName+":"+executionMode;
    SessionEntry entry=SESSIONS.get(key);boolean cached=entry!=null;
    if(entry==null) {
      makeRoom(model.length());
      boolean wantsAcceleration=!executionMode.equals("cpu");String reason=null;
      if(wantsAcceleration)reason=AndroidExecutionPolicy.nnapiFallbackReason(model.getName(),shape,
        android.os.Build.VERSION.SDK_INT,android.os.Build.MODEL,OrtEnvironment.getAvailableProviders().contains(OrtProvider.NNAPI));
      if(wantsAcceleration&&reason==null) {
        try {entry=create(model,input.getParentFile(),shape,true,null);}
        catch(OrtException|IllegalArgumentException failure) {reason="NNAPI initialization failed; CPU fallback: "+failure.getMessage();}
      }
      if(entry==null)entry=create(model,input.getParentFile(),shape,false,reason);
      if(entry.bytes<=MODEL_BUDGET)SESSIONS.put(key,entry);
    }
    double sessionLookupMs=(System.nanoTime()-sessionStart)/1e6;
    long start=System.nanoTime();List<Output> outputs;
    try {outputs=execute(entry,data,shape,inputName);}
    catch(OrtException|IllegalStateException failure) {
      SESSIONS.remove(key);
      if(!entry.registeredProvider.equals("nnapi")) { closeEntry(entry); throw failure; }
      closeEntry(entry);
      entry=create(model,input.getParentFile(),shape,false,"NNAPI execution failed; CPU fallback: "+failure.getMessage());if(entry.bytes<=MODEL_BUDGET)SESSIONS.put(key,entry);cached=false;
      start=System.nanoTime();try { outputs=execute(entry,data,shape,inputName); } catch(Exception cpuFailure) {SESSIONS.remove(key);closeEntry(entry);throw cpuFailure;}
    }
    double runMs=(System.nanoTime()-start)/1e6;entry.runs++;
    long profileStart=System.nanoTime();profile(entry);
    double profileMs=(System.nanoTime()-profileStart)/1e6;
    Map<String,Object> diagnostics=new LinkedHashMap<>();diagnostics.put("model",entry.model);
    diagnostics.put("shape",Arrays.toString(shape));diagnostics.put("requestedProvider",executionMode.equals("cpu")?"cpu":"nnapi");
    diagnostics.put("registeredProvider",entry.registeredProvider);diagnostics.put("effectiveProvider",entry.effectiveProvider);
    diagnostics.put("observedProviders",new ArrayList<>(entry.providerEvents.keySet()));
    diagnostics.put("providerNodeEvents",new LinkedHashMap<>(entry.providerEvents));
    boolean providerObserved=entry.providerEvents.getOrDefault("NnapiExecutionProvider",0)>0;
    diagnostics.put("acceleratedProviderObserved",providerObserved);
    // ORT profiling identifies the EP, but not the selected NNAPI device/driver.
    // Emulator sample drivers can execute NNAPI with CPU_DISABLED, so neither
    // provider registration nor kernel events prove physical GPU/NPU placement.
    diagnostics.put("hardwareAccelerationObserved",false);
    diagnostics.put("hardwarePlacement","unverified");
    if(providerObserved)diagnostics.put("hardwarePlacementNote","NNAPI kernels observed with CPU_DISABLED; physical GPU/NPU placement is not exposed by this runtime");
    if(entry.fallbackReason!=null)diagnostics.put("fallbackReason",entry.fallbackReason);
    diagnostics.put("sessionLoadMs",entry.loadMs);diagnostics.put("lastRunMs",runMs);diagnostics.put("cacheHit",cached);diagnostics.put("runCount",entry.runs);
    diagnostics.put("inputReadMs",inputReadMs);diagnostics.put("sessionLookupMs",sessionLookupMs);
    diagnostics.put("profileMs",profileMs);diagnostics.put("totalMs",(System.nanoTime()-totalStart)/1e6);
    DIAGNOSTICS.put(entry.model+Arrays.toString(shape),diagnostics);
    while(DIAGNOSTICS.size()>24)DIAGNOSTICS.remove(DIAGNOSTICS.keySet().iterator().next());
    if(entry.bytes>MODEL_BUDGET)closeEntry(entry);
    return outputs;
  }
  /** Creates and caches the session, then runs one zero tensor so allocator arenas exist before the first scan. */
  public static synchronized Map<String,Object> warm(File model, long[] shape, String inputName, File scratch) throws Exception {
    if(shape.length==0)throw new IllegalArgumentException("Empty tensor shape");
    long count=1;
    for(long size:shape){if(size<=0)throw new IllegalArgumentException("Invalid shape");count=Math.multiplyExact(count,size);}
    if(count>16000000)throw new IllegalArgumentException("Invalid tensor length");
    String key=model.getCanonicalPath()+":"+model.length()+":"+model.lastModified()+":"+Arrays.toString(shape)+":"+inputName+":"+executionMode;
    Map<String,Object> result=new LinkedHashMap<>();result.put("model",model.getName());
    if(SESSIONS.containsKey(key)) { result.put("cached",true); return result; }
    long start=System.nanoTime();
    makeRoom(model.length());
    boolean wantsAcceleration=!executionMode.equals("cpu");String reason=null;
    if(wantsAcceleration)reason=AndroidExecutionPolicy.nnapiFallbackReason(model.getName(),shape,
      android.os.Build.VERSION.SDK_INT,android.os.Build.MODEL,OrtEnvironment.getAvailableProviders().contains(OrtProvider.NNAPI));
    SessionEntry entry=null;
    if(wantsAcceleration&&reason==null) {
      try {entry=create(model,scratch,shape,true,null);}
      catch(OrtException|IllegalArgumentException failure) {reason="NNAPI initialization failed; CPU fallback: "+failure.getMessage();}
    }
    if(entry==null)entry=create(model,scratch,shape,false,reason);
    if(entry.bytes>MODEL_BUDGET) { closeEntry(entry); result.put("cached",false); return result; }
    SESSIONS.put(key,entry);
    ByteBuffer zeros=ByteBuffer.allocateDirect(Math.toIntExact(count*4)).order(ByteOrder.LITTLE_ENDIAN);
    try { execute(entry,zeros,shape,inputName); profile(entry); }
    catch(OrtException|IllegalStateException failure) { SESSIONS.remove(key); closeEntry(entry); throw failure; }
    result.put("cached",false);result.put("warmMs",(System.nanoTime()-start)/1e6);
    return result;
  }
  public static synchronized void releaseMemory() {
    try { clearSessions(); } catch(OrtException ignored) {}
  }
  public static void write(File destination, float[] values) throws IOException {
    try (FileOutputStream stream = new FileOutputStream(destination)) {
      ByteBuffer bytes = ByteBuffer.allocate(16384).order(ByteOrder.LITTLE_ENDIAN);
      for (float value : values) {
        if (bytes.remaining() < 4) { stream.write(bytes.array(), 0, bytes.position()); bytes.clear(); }
        bytes.putFloat(value);
      }
      stream.write(bytes.array(), 0, bytes.position());
    }
  }
}
