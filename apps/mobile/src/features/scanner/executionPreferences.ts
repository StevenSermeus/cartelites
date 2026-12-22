import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import runtime, { type ExecutionMode } from '../../../modules/cardcorpus-runtime';
const key = 'cartelite.scanner.execution';
let applied: ExecutionMode | undefined;
export async function readExecutionMode(): Promise<ExecutionMode> {
  const value = await SecureStore.getItemAsync(key);
  return value === 'accelerated' || value === 'auto' ? value : 'cpu';
}
export async function saveExecutionMode(mode: ExecutionMode) {
  await SecureStore.setItemAsync(key, mode);
}
/** Apply at the scan boundary, never change providers during an inference.
 * On iOS, acceleration means the pack's native Core ML models; ONNX Runtime's own Core ML
 * provider measured slower than its CPU path, so ONNX fallbacks stay on CPU. */
export async function applyExecutionPreference(): Promise<{ coreml: boolean }> {
  const mode = await readExecutionMode();
  const coreml = Platform.OS === 'ios' && mode !== 'cpu' && !!runtime?.runCoreMLTensor;
  const onnxMode: ExecutionMode = coreml ? 'cpu' : mode;
  if (!runtime?.configureExecution) {
    if (mode === 'accelerated') throw new Error('Mettez à jour l’application pour activer l’accélération.');
    return { coreml };
  }
  if (applied !== onnxMode) {
    await runtime.configureExecution(onnxMode);
    applied = onnxMode;
  }
  return { coreml };
}
