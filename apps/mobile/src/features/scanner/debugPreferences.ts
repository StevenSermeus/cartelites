import * as SecureStore from 'expo-secure-store';
const key = 'cartelite.scanner.debug';
/** Debug scans report stage durations; normal scans are the default. */
export async function readScanDebug(): Promise<boolean> {
  return (await SecureStore.getItemAsync(key)) === '1';
}
export async function saveScanDebug(enabled: boolean) {
  if (enabled) await SecureStore.setItemAsync(key, '1');
  else await SecureStore.deleteItemAsync(key);
}
