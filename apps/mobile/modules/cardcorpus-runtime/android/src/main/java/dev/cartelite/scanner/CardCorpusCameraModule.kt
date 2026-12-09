package dev.cartelite.scanner

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.Promise

class CardCorpusCameraModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CardCorpusCamera")
    View(CardCorpusCameraView::class) {
      Events("onCameraReady", "onCameraError", "onDetection")
      Prop("active") { view: CardCorpusCameraView, value: Boolean -> view.setActive(value) }
      Prop("detectionEnabled") { view: CardCorpusCameraView, value: Boolean -> view.setDetection(value) }
      AsyncFunction("takePictureAsync") { view: CardCorpusCameraView, promise: Promise -> view.takePicture(promise) }
    }
  }
}
