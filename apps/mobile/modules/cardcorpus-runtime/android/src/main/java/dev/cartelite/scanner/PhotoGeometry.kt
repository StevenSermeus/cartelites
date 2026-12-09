package dev.cartelite.scanner

import android.graphics.*
import android.media.ExifInterface
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.UUID
import kotlin.math.*

/** Local image preparation. Coordinates always refer to the EXIF-oriented image. */
object PhotoGeometry {
  fun local(path: String, roots: List<File>): File {
    val file = File(if(path.startsWith("file:")) java.net.URI(path) else java.net.URI(File(path).toURI().toString())).canonicalFile
    require(roots.any { file.path.startsWith(it.canonicalPath + File.separator) }) { "Image must be in application storage" }
    require(file.isFile) { "Missing image" }
    return file
  }
  fun load(file: File): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, bounds)
    require(bounds.outWidth > 0 && bounds.outHeight > 0 && bounds.outWidth.toLong()*bounds.outHeight <= 100_000_000) { "Unsupported image dimensions" }
    val decode = BitmapFactory.Options().apply { inSampleSize = 1 }
    while (max(bounds.outWidth, bounds.outHeight) / decode.inSampleSize > 4096) decode.inSampleSize *= 2
    val bitmap = BitmapFactory.decodeFile(file.path, decode) ?: error("Cannot decode image")
    val orientation = try { ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) } catch (_: Exception) { 1 }
    val matrix = Matrix()
    when(orientation) {
      2 -> matrix.setScale(-1f, 1f)
      3 -> matrix.setRotate(180f)
      4 -> matrix.setScale(1f, -1f)
      5 -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
      6 -> matrix.setRotate(90f)
      7 -> { matrix.setRotate(270f); matrix.postScale(-1f, 1f) }
      8 -> matrix.setRotate(270f)
    }
    return if(orientation in 2..8) Bitmap.createBitmap(bitmap,0,0,bitmap.width,bitmap.height,matrix,true).also { if(it !== bitmap) bitmap.recycle() } else bitmap
  }
  private fun output(cache: File, extension: String) = File(cache,"cardcorpus-images/${UUID.randomUUID()}.$extension").also { it.parentFile!!.mkdirs() }
  fun warp(file: File, corners: List<List<Double>>, width: Int, height: Int, cache: File): Map<String,Any> {
    require(corners.size==4 && corners.all { it.size==2 && it.all(Double::isFinite) })
    require(width in 1..2048 && height in 1..2048)
    val source=load(file)
    try {
      val transform=Matrix()
      check(transform.setPolyToPoly(corners.flatten().map(Double::toFloat).toFloatArray(),0,floatArrayOf(0f,0f,width.toFloat(),0f,width.toFloat(),height.toFloat(),0f,height.toFloat()),0,4)) { "Degenerate card corners" }
      val result=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
      try {
        Canvas(result).drawBitmap(source,transform,Paint(Paint.FILTER_BITMAP_FLAG))
        val target=output(cache,"png")
        target.outputStream().use { check(result.compress(Bitmap.CompressFormat.PNG,100,it)) }
        return mapOf("uri" to target.toURI().toString(),"width" to width,"height" to height)
      } finally { result.recycle() }
    } finally { source.recycle() }
  }
  fun prepare(file: File, options: Map<String,Any?>, cache: File): Map<String,Any> {
    val source=load(file)
    try {
      if(options["detector"]==true) {
        val prepared=DetectorGeometry.prepare(source)
        val target=output(cache,"f32"); TensorRunner.write(target,prepared.tensor)
        return mapOf("uri" to target.toURI().toString(),"shape" to listOf(1,3,prepared.height,prepared.width),"width" to source.width,"height" to source.height,"gainX" to prepared.gainX,"gainY" to prepared.gainY)
      }
      val width=(options["width"] as Number).toInt(); val height=(options["height"] as Number).toInt()
      require(width in 1..2048 && height in 1..2048)
      val gray=options["gray"]==true; val channels=if(gray)1 else 3
      @Suppress("UNCHECKED_CAST") val regions=(options["regions"] as? List<List<Number>>) ?: listOf(listOf(0.0,0.0,1.0,1.0))
      require(regions.size in 1..200 && regions.size.toLong()*channels*width*height <= 16_000_000)
      @Suppress("UNCHECKED_CAST") val mean=(options["mean"] as? List<Number>)?.map{it.toFloat()} ?: List(channels){0f}
      @Suppress("UNCHECKED_CAST") val std=(options["std"] as? List<Number>)?.map{it.toFloat()} ?: List(channels){1f}
      require(mean.size==channels && std.size==channels && std.all{it>0 && it.isFinite()})
      val tensor=FloatArray(regions.size*channels*width*height)
      regions.forEachIndexed { batch,region ->
        require(region.size==4 && region.all{it.toDouble().isFinite()})
        var left=region[0].toFloat()*source.width; var top=region[1].toFloat()*source.height
        var rw=region[2].toFloat()*source.width; var rh=region[3].toFloat()*source.height
        require(rw>0 && rh>0)
        if(options["centerCrop"]==true) { val side=min(rw,rh);left+=(rw-side)/2;top+=(rh-side)/2;rw=side;rh=side }
        val dest=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
        try {
          val canvas=Canvas(dest); canvas.drawColor(Color.rgb(128,128,128))
          val actualWidth=if(options["preserveAspect"]==true) min(width,max(16,(height*rw/rh).roundToInt())) else width
          canvas.drawBitmap(source,Rect(left.toInt().coerceIn(0,source.width-1),top.toInt().coerceIn(0,source.height-1),(left+rw).toInt().coerceIn(1,source.width),(top+rh).toInt().coerceIn(1,source.height)),RectF(0f,0f,actualWidth.toFloat(),height.toFloat()),Paint(Paint.FILTER_BITMAP_FLAG))
          val pixels=IntArray(width*height);dest.getPixels(pixels,0,width,0,0,width,height)
          for(i in pixels.indices) for(c in 0 until channels) {
            val p=pixels[i]; val v=if(gray) (.299f*((p shr 16)and 255)+.587f*((p shr 8)and 255)+.114f*(p and 255))/255f else ((p shr ((2-c)*8))and 255)/255f
            tensor[(batch*channels+c)*width*height+i]=(v-mean[c])/std[c]
          }
        } finally { dest.recycle() }
      }
      val target=output(cache,"f32");TensorRunner.write(target,tensor)
      return mapOf("uri" to target.toURI().toString(),"shape" to listOf(regions.size,channels,height,width),"width" to source.width,"height" to source.height)
    } finally { source.recycle() }
  }
}
