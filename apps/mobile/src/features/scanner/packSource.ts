/** Public scanner assets only; this bucket never contains business attachments. */
export const DEFAULT_SCANNER_PACK_UPDATE_URL =
  'https://pub-3f7daa9efd61470c8ca1079db8f08695.r2.dev/scanner/packs/latest.json';

// A deployment can override the public source, or set an empty value to use its API.
export const scannerPackUpdateUrl =
  process.env.EXPO_PUBLIC_SCANNER_PACK_UPDATE_URL ?? DEFAULT_SCANNER_PACK_UPDATE_URL;
