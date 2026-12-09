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
/** Apply at the scan boundary, never change providers during an inference. */
export async function applyExecutionPreference() {
  const mode = await readExecutionMode();
  if (!runtime?.configureExecution) {
    if (mode === 'accelerated') throw new Error('Mettez à jour l’application pour activer l’accélération.');
    return;
  }
  if (applied !== mode) {
    await runtime.configureExecution(mode);
    applied = mode;
  }
}
