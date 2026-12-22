import ExpoModulesCore
import AVFoundation
import Vision
import CoreImage
import UIKit

public class CardCorpusCameraModule: Module {
  public func definition() -> ModuleDefinition {
    Name("CardCorpusCamera")
    View(CardCorpusCameraView.self) {
      Events("onCameraReady", "onCameraError", "onDetection")
      Prop("active") { (view: CardCorpusCameraView, value: Bool) in view.active = value }
      Prop("detectionEnabled") { (view: CardCorpusCameraView, value: Bool) in view.detectionEnabled = value }
      AsyncFunction("takePictureAsync") { (view: CardCorpusCameraView, promise: Promise) in view.takePicture(promise) }
    }
  }
}

public final class CardCorpusCameraView: ExpoView, AVCaptureVideoDataOutputSampleBufferDelegate, AVCapturePhotoCaptureDelegate {
  let onCameraReady = EventDispatcher()
  let onCameraError = EventDispatcher()
  let onDetection = EventDispatcher()
  var active = false { didSet { reconcile() } }
  var detectionEnabled = true { didSet { updateDetection() } }
  private let session = AVCaptureSession()
  private let queue = DispatchQueue(label: "cardcorpus.camera", qos: .userInitiated)
  private let visionQueue = DispatchQueue(label: "cardcorpus.geometry", qos: .userInitiated)
  private lazy var preview = AVCaptureVideoPreviewLayer(session: session)
  private let photos = AVCapturePhotoOutput()
  private let video = AVCaptureVideoDataOutput()
  private let requestLock = NSLock()
  private var currentRequest: VNRequest?
  private var observers: [NSObjectProtocol] = []
  // Queue-owned state, except presentation generation and bounds (main).
  private var capture: Promise?
  private var captureID: Int64?
  private var configured = false
  private var generation = 0
  private var frameGeneration = 0
  private var detect = false
  private var lastTime: Double = 0
  private var lastSeen: Double = 0
  private var previous: [CGPoint]?
  private var stable = 0
  private var orientation: AVCaptureVideoOrientation = .portrait
  private var foreground = true

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    preview.videoGravity = .resizeAspectFill
    layer.addSublayer(preview)
    foreground = UIApplication.shared.applicationState != .background
    for name in [UIApplication.didEnterBackgroundNotification, UIApplication.willEnterForegroundNotification] {
      observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] note in
        self?.foreground = note.name == UIApplication.willEnterForegroundNotification
        self?.reconcile()
      })
    }
  }
  deinit {
    observers.forEach(NotificationCenter.default.removeObserver)
    let session = session
    capture?.reject("CAMERA_UNMOUNTED", "Camera view released")
    queue.async { if session.isRunning { session.stopRunning() }; session.inputs.forEach { session.removeInput($0) } }
  }
  public override func didMoveToWindow() { super.didMoveToWindow(); reconcile() }
  public override func layoutSubviews() {
    super.layoutSubviews(); preview.frame = bounds
    let next: AVCaptureVideoOrientation
    switch window?.windowScene?.interfaceOrientation {
    case .landscapeLeft: next = .landscapeLeft
    case .landscapeRight: next = .landscapeRight
    case .portraitUpsideDown: next = .portraitUpsideDown
    default: next = .portrait
    }
    preview.connection?.videoOrientation = next
    if next != orientation { orientation = next; reconcile() }
  }
  private func updateDetection() {
    let enabled = detectionEnabled
    visionQueue.async { [weak self] in self?.detect = enabled; self?.previous = nil; self?.stable = 0 }
    if !enabled { cancelDetection(); onDetection(["corners": NSNull()]) }
  }
  private func reconcile() {
    generation += 1
    let token = generation, running = active && foreground && window != nil, rotation = orientation
    cancelDetection()
    onDetection(["corners": NSNull()])
    visionQueue.async { [weak self] in self?.frameGeneration = -1; self?.previous = nil; self?.stable = 0 }
    updateDetection()
    queue.async { [weak self] in
      guard let self else { return }
      if !running {
        self.capture?.reject("CAMERA_INACTIVE", "Camera stopped"); self.capture = nil; self.captureID = nil
        if self.session.isRunning { self.session.stopRunning() }
        self.session.beginConfiguration()
        self.session.inputs.forEach { self.session.removeInput($0) }
        self.session.outputs.forEach { self.session.removeOutput($0) }
        self.session.commitConfiguration(); self.configured = false
        return
      }
      do {
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else { throw CameraFailure.message("Camera permission is required") }
        if !self.configured {
          self.session.beginConfiguration()
          defer { self.session.commitConfiguration() }
          self.session.sessionPreset = .photo
          guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back) else { throw CameraFailure.message("No back camera available") }
          try device.lockForConfiguration()
          if device.isFocusModeSupported(.continuousAutoFocus) { device.focusMode = .continuousAutoFocus }
          if device.isExposureModeSupported(.continuousAutoExposure) { device.exposureMode = .continuousAutoExposure }
          device.unlockForConfiguration()
          let input = try AVCaptureDeviceInput(device: device)
          guard self.session.canAddInput(input) else { throw CameraFailure.message("Camera input unavailable") }
          self.session.addInput(input)
          guard self.session.canAddOutput(self.photos), self.session.canAddOutput(self.video) else { throw CameraFailure.message("Camera output unavailable") }
          self.session.addOutput(self.photos); self.session.addOutput(self.video)
          self.photos.maxPhotoQualityPrioritization = .quality
          self.photos.isHighResolutionCaptureEnabled = true
          self.video.alwaysDiscardsLateVideoFrames = true
          self.video.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
          self.video.setSampleBufferDelegate(self, queue: self.visionQueue)
          self.configured = true
        }
        self.video.connection(with: .video)?.videoOrientation = rotation
        self.photos.connection(with: .video)?.videoOrientation = rotation
        self.visionQueue.async { [weak self] in self?.frameGeneration = token; self?.previous = nil; self?.stable = 0 }
        if !self.session.isRunning { self.session.startRunning() }
        DispatchQueue.main.async { [weak self] in guard let self, self.generation == token else { return }; self.preview.connection?.videoOrientation = rotation; self.onCameraReady([:]) }
      } catch {
        self.session.beginConfiguration()
        self.session.inputs.forEach { self.session.removeInput($0) }
        self.session.outputs.forEach { self.session.removeOutput($0) }
        self.session.commitConfiguration(); self.configured = false
        DispatchQueue.main.async { [weak self] in guard let self, self.generation == token else { return }; self.onCameraError(["message": error.localizedDescription]) }
      }
    }
  }
  func takePicture(_ promise: Promise) {
    queue.async { [weak self] in
      guard let self, self.session.isRunning else { promise.reject("CAMERA_INACTIVE", "Camera is not active"); return }
      guard self.capture == nil else { promise.reject("CAPTURE_BUSY", "A photo is already pending"); return }
      self.capture = promise
      let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
      // Recognition decodes at most 4096 px, which a standard 12 MP photo already covers;
      // high-resolution and quality-first processing only lengthen the shutter.
      settings.photoQualityPrioritization = .balanced
      settings.isHighResolutionPhotoEnabled = false
      self.captureID = settings.uniqueID
      self.photos.capturePhoto(with: settings, delegate: self)
    }
  }
  public func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
    queue.async { [weak self] in
      guard let self, self.captureID == photo.resolvedSettings.uniqueID, let promise = self.capture else { return }
      self.capture = nil; self.captureID = nil
      do {
        if let error { throw error }
        guard let data = photo.fileDataRepresentation(), let image = UIImage(data: data) else { throw CameraFailure.message("Photo encoding failed") }
        let url = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("cardcorpus-\(UUID().uuidString).jpg")
        try data.write(to: url, options: .atomic)
        promise.resolve(["uri": url.absoluteString, "width": Int(image.size.width * image.scale), "height": Int(image.size.height * image.scale)])
      } catch { promise.reject("CAPTURE_FAILED", error.localizedDescription) }
    }
  }
  public func photoOutput(_ output: AVCapturePhotoOutput, didFinishCaptureFor resolvedSettings: AVCaptureResolvedPhotoSettings, error: Error?) {
    guard let error else { return }
    queue.async { [weak self] in
      guard let self, self.captureID == resolvedSettings.uniqueID else { return }
      self.capture?.reject("CAPTURE_FAILED", error.localizedDescription)
      self.capture = nil; self.captureID = nil
    }
  }
  public func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
    let now = CACurrentMediaTime()
    guard detect, now - lastTime >= 0.14, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    lastTime = now
    let token = frameGeneration
    let size = CGSize(width: CVPixelBufferGetWidth(buffer), height: CVPixelBufferGetHeight(buffer))
    let request = VNDetectRectanglesRequest()
    requestLock.lock(); currentRequest = request; requestLock.unlock()
    defer { requestLock.lock(); currentRequest = nil; requestLock.unlock() }
    request.maximumObservations = 8; request.minimumConfidence = 0.55
    request.minimumAspectRatio = 0.45; request.maximumAspectRatio = 0.9
    request.minimumSize = 0.12; request.quadratureTolerance = 25
    do {
      // Bound Vision input independently of still-photo resolution.
      let factor = min(1, 720 / max(size.width, size.height))
      let reduced = CIImage(cvPixelBuffer: buffer).transformed(by: CGAffineTransform(scaleX: factor, y: factor))
      try VNImageRequestHandler(ciImage: reduced, orientation: .up).perform([request])
      // A missed frame must stop auto-capture, but need not erase tracking identity.
      if now - lastSeen > 0.35 { previous = nil; stable = 0 }
      let candidates = (request.results ?? []).map { [$0.topLeft, $0.topRight, $0.bottomRight, $0.bottomLeft] }
        .filter { CardCorpusCameraGeometry.valid($0, image: size) }
      guard var points = CardCorpusCameraGeometry.select(candidates, previous: previous) else {
        emit(nil, size: size, token: token); return
      }
      lastSeen = now
      if let old = previous, zip(old, points).allSatisfy({ hypot($0.x-$1.x, $0.y-$1.y) < 0.055 }) {
        stable += 1
        points = zip(old, points).map { CGPoint(x: $0.x * 0.35 + $1.x * 0.65, y: $0.y * 0.35 + $1.y * 0.65) }
      } else { stable = 1 }
      previous = points
      emit(stable >= 2 ? points : nil, size: size, token: token)
    } catch { previous = nil; stable = 0; emit(nil, size: size, token: token) }
  }
  private func cancelDetection() {
    requestLock.lock(); let request = currentRequest; requestLock.unlock()
    request?.cancel()
  }
  private func emit(_ points: [CGPoint]?, size: CGSize, token: Int) {
    DispatchQueue.main.async { [weak self] in
      guard let self, self.generation == token, self.active, self.foreground, self.window != nil, self.detectionEnabled else { return }
      let projected = points.flatMap { CardCorpusCameraGeometry.project($0, image: size, view: self.bounds.size) }
      self.onDetection(["corners": projected as Any? ?? NSNull()])
    }
  }
}
private enum CameraFailure: LocalizedError {
  case message(String)
  var errorDescription: String? { switch self { case .message(let text): return text } }
}
