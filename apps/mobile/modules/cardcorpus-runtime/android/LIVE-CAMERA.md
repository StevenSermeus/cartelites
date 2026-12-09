# Android live card geometry

`CardCorpusCameraModule` exposes the `CardCorpusCamera` Expo view. The UI owns permissions and the orange SVG overlay; native code emits normalized coordinates in the actual preview view, not sensor or photo coordinates. `takePictureAsync()` captures a JPEG in private app cache, with dimensions corrected for EXIF rotation; the recognition pipeline consumes that original JPEG.

Preview, capture and analysis share a CameraX ViewPort. CameraX `CoordinateTransform` maps the analysis output into `PreviewView` after rotation and fill-center cropping. Only this view's use cases are unbound on inactivity/detachment. Generation tokens discard late provider completions and detection events. Analysis uses keep-only-latest, always closes ImageProxy, and runs on a dedicated single worker. Frames are sampled at most every 180 ms and downsampled to at most 640 pixels per side. These are workload bounds, not a measured frame-rate promise.

OpenCV 4.12 performs Gaussian blur, Canny, morphological closing and contour approximation. Candidates must be convex four-corner contours with sufficient area, plausible aspect ratio, bounded corner angles and opposite-side foreshortening. Candidates touching the image border are rejected. Two nearby observations are required before emission; missed or invalid contours immediately emit null. No fallback rectangle is drawn. A card-shaped book or other rectangular object can still qualify: this detects geometry, not card identity. Low contrast, strong reflections, occlusion and extreme perspective may suppress detection. Catalogue recognition still occurs only after taking a photo.

Dependencies use official OpenCV Maven publication and CameraX 1.6.0, matching the installed Expo Camera version. References:
- https://docs.opencv.org/4.x/d5/df8/tutorial_dev_with_OCV_on_Android.html
- https://developer.android.com/reference/androidx/camera/view/transform/CoordinateTransform
- https://developer.android.com/media/camera/camerax/configuration

Validation: `:cardcorpus-runtime:compileDebugKotlin` passes. `CardQuadDetectorTest` exercises synthetic tilted card versus empty/square scenes, clipped/extreme quadrilateral rejection, and CameraX coordinate mapping with 90-degree rotation and fill-center cropping. This is not a real-camera accuracy or performance benchmark; installation and live camera capture must also be smoke-tested in the app.


Preview layout: the native Expo view opts into Android child layout and explicitly
measures PreviewView. CameraX adds TextureView after binding; without handling
its layout request under React Native, Samsung logs showed a 0 x 0 SurfaceTexture
and a black preview despite the camera opening. The corrected view remeasures
asynchronous native children within the dimensions supplied by Yoga.


Production recognition also requires the module's consumer ProGuard rules:
ONNX JNI resolves `ai.onnxruntime` classes and members by their original names.
A physical Release scan exposed `ClassNotFoundException: ai.onnxruntime.TensorInfo`
followed by JNI SIGABRT; the debug native probe did not exercise R8 minification.
The consumer rules now preserve that Java/native ABI. Release mapping inspection
and a scan in the actual app are required in addition to debug tensor tests.

Android continuity update (2026-12-09): among candidates passing the same geometry
filters, prefer corners within 6% per axis of the last observation before falling
back to largest area. The analysis-space preference expires after 400 ms and is
cleared on camera/detection generation or dimension changes. It never supplies
corners on a missing frame: null still resets stability and automatic capture.
Results delayed over 400 ms are rejected; toggling detection invalidates in-flight
results. The luminance byte array is reused only by the single analysis worker.
Synthetic regression covers competing rectangles, blank-frame loss and acquisition
elsewhere. This does not establish physical camera tracking accuracy; other
card-shaped objects can still qualify.
