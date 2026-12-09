package dev.cartelite.scanner

import android.content.Context
import android.graphics.BitmapFactory
import android.util.Size
import android.os.SystemClock
import androidx.camera.core.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.camera.view.transform.ImageProxyTransformFactory
import androidx.camera.view.transform.CoordinateTransform
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.viewevent.EventDispatcher
import org.opencv.android.OpenCVLoader
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import kotlin.math.*

class CardCorpusCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  // CameraX inserts its TextureView asynchronously. React Native otherwise ignores
  // that child's requestLayout, leaving the camera surface at 0 x 0.
  override val shouldUseAndroidLayout = true
  private val preview = PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE; scaleType = PreviewView.ScaleType.FILL_CENTER }
  private val onCameraReady by EventDispatcher()
  private val onCameraError by EventDispatcher()
  private val onDetection by EventDispatcher<Map<String, Any?>>()
  private var active = false
  @Volatile private var detect = true
  @Volatile private var generation = 0
  private var provider: ProcessCameraProvider? = null
  private var capture: ImageCapture? = null
  private var analysis: ImageAnalysis? = null
  private var previewUseCase: Preview? = null
  private var executor = Executors.newSingleThreadExecutor()
  private var lastAnalysis = 0L
  // Analysis-worker state only; generation changes invalidate it before reuse.
  private var analysisGeneration = -1
  private var analysisDetectionGeneration = -1
  private var analysisWidth = 0
  private var analysisHeight = 0
  private var preferred: FloatArray? = null
  private var preferredAt = 0L
  private var luminance = ByteArray(0)
  @Volatile private var detectionGeneration = 0
  private var previous: FloatArray? = null
  private var stableFrames = 0
  private var capturing = false
  private var streamObserver: Observer<PreviewView.StreamState>? = null
  init { addView(preview, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)) }
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    measureChild(preview, widthMeasureSpec, heightMeasureSpec)
    setMeasuredDimension(
      resolveSize(preview.measuredWidth, widthMeasureSpec),
      resolveSize(preview.measuredHeight, heightMeasureSpec)
    )
  }
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    preview.layout(0, 0, right-left, bottom-top)
    if (changed && active && isAttachedToWindow) restart()
  }
  fun setActive(value: Boolean) { if(active != value) { active=value; restart() } }
  fun setDetection(value: Boolean) { detectionGeneration++; detect=value; previous=null; stableFrames=0; if(!value) onDetection(mapOf("corners" to null)) }
  override fun onAttachedToWindow() { super.onAttachedToWindow(); if(executor.isShutdown) executor=Executors.newSingleThreadExecutor(); restart() }
  override fun onDetachedFromWindow() { stop(); executor.shutdown(); super.onDetachedFromWindow() }
  private fun stop() {
    generation++; analysis?.clearAnalyzer()
    streamObserver?.let { preview.previewStreamState.removeObserver(it) }; streamObserver=null
    val uses = listOfNotNull(previewUseCase, capture, analysis).toTypedArray()
    if(uses.isNotEmpty()) provider?.unbind(*uses)
    capture=null; analysis=null; previewUseCase=null; previous=null; stableFrames=0
    onDetection(mapOf("corners" to null))
  }
  private fun restart() {
    stop()
    if(!active || !isAttachedToWindow || width==0 || height==0) return
    val token=generation
    val future=ProcessCameraProvider.getInstance(context)
    future.addListener({
      if(token!=generation || !active || !isAttachedToWindow) return@addListener
      try {
        check(OpenCVLoader.initLocal()) { "OpenCV initialization failed" }
        val owner=appContext.currentActivity as? LifecycleOwner ?: error("Camera requires a lifecycle owner")
        val p=future.get(); provider=p
        val rotation=display.rotation
        val pv=Preview.Builder().setTargetRotation(rotation).build()
        val cap=ImageCapture.Builder().setTargetRotation(rotation).setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).setJpegQuality(95).build()
        val an=ImageAnalysis.Builder().setTargetRotation(rotation).setTargetResolution(Size(640,480)).setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
        pv.setSurfaceProvider(preview.surfaceProvider)
        previewUseCase=pv; capture=cap; analysis=an
        an.setAnalyzer(executor) { image -> analyze(image, token) }
        val viewport=preview.viewPort ?: error("Camera preview has no viewport")
        p.bindToLifecycle(owner, CameraSelector.DEFAULT_BACK_CAMERA, UseCaseGroup.Builder().setViewPort(viewport).addUseCase(pv).addUseCase(cap).addUseCase(an).build())
        streamObserver=Observer { state -> if(token==generation && state==PreviewView.StreamState.STREAMING) onCameraReady(emptyMap<String,Any>()) }
        preview.previewStreamState.observe(owner, streamObserver!!)
      } catch(e: Exception) { stop(); onCameraError(mapOf("message" to (e.message ?: "Camera initialization failed"))) }
    }, ContextCompat.getMainExecutor(context))
  }
  // A detached executor may finish while reattachment creates its successor.
  @Synchronized private fun analyze(image: ImageProxy, token: Int) {
    try {
      val now=SystemClock.elapsedRealtime()
      if(!detect || token!=generation || now-lastAnalysis<180) return
      lastAnalysis=now
      val detectionToken=detectionGeneration
      if (analysisGeneration != token || analysisDetectionGeneration != detectionToken) {
        preferred=null; analysisGeneration=token; analysisDetectionGeneration=detectionToken
      }
      if (now-preferredAt>400) preferred=null
      val step=max(1, ceil(max(image.width,image.height)/640.0).toInt())
      val w=image.width/step; val h=image.height/step
      if(w!=analysisWidth || h!=analysisHeight) { preferred=null; analysisWidth=w; analysisHeight=h }
      val plane=image.planes[0]; val buffer=plane.buffer; val base=buffer.position()
      if(luminance.size != w*h) luminance=ByteArray(w*h)
      val bytes=luminance
      for(y in 0 until h) for(x in 0 until w) bytes[y*w+x]=buffer.get(base+y*step*plane.rowStride+x*step*plane.pixelStride)
      val observed=CardQuadDetector.detect(bytes,w,h,preferred)
      if(observed!=null) { preferred=observed.copyOf(); preferredAt=now }
      val found=observed?.also { for(i in it.indices) it[i]*=step.toFloat() }
      val source=ImageProxyTransformFactory().apply { isUsingCropRect=true; isUsingRotationDegrees=false }.getOutputTransform(image)
      post {
        if(token!=generation || detectionToken!=detectionGeneration || !detect) return@post
        // A delayed worker result is not a fresh observation for auto capture.
        if(SystemClock.elapsedRealtime()-now>400) { previous=null; stableFrames=0; onDetection(mapOf("corners" to null)); return@post }
        val target=preview.outputTransform
        if(found==null || target==null || width==0 || height==0) { previous=null; stableFrames=0; onDetection(mapOf("corners" to null)); return@post }
        CoordinateTransform(source,target).mapPoints(found)
        for(i in 0..3) { found[i*2]/=width; found[i*2+1]/=height }
        if(found.any { !it.isFinite() || it<0 || it>1 }) { previous=null; stableFrames=0; onDetection(mapOf("corners" to null)); return@post }
        val old=previous
        if(old!=null && found.indices.all { abs(found[it]-old[it])<.06f }) { stableFrames++; for(i in found.indices) found[i]=old[i]*.35f+found[i]*.65f }
        else stableFrames=1
        previous=found
        onDetection(mapOf("corners" to if(stableFrames>=2) (0..3).map { listOf(found[2*it],found[2*it+1]) } else null))
      }
    } catch(e: Exception) { post { if(token==generation) { previous=null; stableFrames=0; onDetection(mapOf("corners" to null)); onCameraError(mapOf("message" to (e.message ?: "Contour analysis failed"))) } } }
    finally { image.close() }
  }
  fun takePicture(promise: Promise) {
    val cap=capture
    if(!active || cap==null || capturing) { promise.reject("ERR_CAMERA_UNAVAILABLE", "Camera is not ready or capture is already in progress", null); return }
    capturing=true
    val file=File(context.cacheDir,"cardcorpus-camera-${UUID.randomUUID()}.jpg")
    cap.takePicture(ImageCapture.OutputFileOptions.Builder(file).build(),ContextCompat.getMainExecutor(context),object: ImageCapture.OnImageSavedCallback {
      override fun onImageSaved(result: ImageCapture.OutputFileResults) {
        capturing=false
        try {
          val dimensions=BitmapFactory.Options().apply { inJustDecodeBounds=true }; BitmapFactory.decodeFile(file.path,dimensions)
          val rotation=ExifInterface(file).rotationDegrees
          val swap=rotation==90 || rotation==270
          promise.resolve(mapOf("uri" to file.toURI().toString(),"width" to if(swap) dimensions.outHeight else dimensions.outWidth,"height" to if(swap) dimensions.outWidth else dimensions.outHeight))
        } catch(e: Exception) { file.delete(); promise.reject("ERR_CAMERA_CAPTURE",e.message,e) }
      }
      override fun onError(error: ImageCaptureException) { capturing=false; file.delete(); promise.reject("ERR_CAMERA_CAPTURE",error.message,error) }
    })
  }
}
