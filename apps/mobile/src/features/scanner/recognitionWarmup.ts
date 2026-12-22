import { warmRecognizer } from '../../../modules/cardcorpus-runtime/recognizePhoto';
import { applyExecutionPreference } from './executionPreferences';
import { scannerPacks } from './packs/expo';

/** Loads the active pack's networks, index and metadata in the background. Safe to call repeatedly:
 * warm state is reused, and anything the system reclaimed under memory pressure is reloaded. */
export async function warmScanner(languages: readonly string[]) {
  if (!languages.length) return;
  const { coreml } = await applyExecutionPreference();
  if (!(await scannerPacks.getActive())) return;
  await scannerPacks.withActive((pack) =>
    warmRecognizer({ packRootUri: pack.rootUri, languages: [...languages], coreml }),
  );
}
