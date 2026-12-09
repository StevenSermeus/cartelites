/**
 * Android resolves expo-print when the print dialog opens, before the service reads
 * the URI (and it can read it again when print settings change). Keep that file in
 * the OS-managed cache: expo-print exposes no Android job-finished callback.
 * iOS resolves after the print interaction ends, so its temporary file can be removed.
 */
export async function printCachedPdf(
  uri: string,
  platform: string,
  print: (options: { uri: string }) => Promise<unknown>,
  remove: (uri: string) => Promise<unknown>,
) {
  try {
    await print({ uri });
  } finally {
    if (platform !== 'android') await remove(uri);
  }
}
