package dev.cartelite.scanner;

/** Conservative, evidence-based exceptions before native provider creation.
 * An OS SIGKILL cannot be recovered by catching an ONNX Runtime exception.
 */
public final class AndroidExecutionPolicy {
  private AndroidExecutionPolicy() {}
  public static String nnapiFallbackReason(String model, long[] shape, int sdk, String deviceModel, boolean providerAvailable) {
    if(sdk<29)return "NNAPI hardware-only selection requires Android API 29 or newer";
    if(!providerAvailable)return "NNAPI execution provider is absent from this runtime";
    String device=deviceModel.replace('_','-').toUpperCase(java.util.Locale.ROOT);
    if(sdk==29&&device.equals("SM-A505FN")&&model.equals("detector-a6d67bdfd6ce774f-v1.onnx")&&
        shape.length==4&&shape[1]==3&&shape[2]>0&&shape[3]>0&&shape[2]*shape[3]>=1280L*960) {
      return "CPU safety fallback: this detector at 1280x960 caused an OS SIGKILL during NNAPI cold inference on SM-A505FN Android 10; equal/larger canvases are disabled pending investigation";
    }
    return null;
  }
}
