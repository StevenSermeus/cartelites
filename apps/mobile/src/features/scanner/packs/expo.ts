import { Platform } from 'react-native';
import { Directory, File, Paths, FileMode } from 'expo-file-system';
import { createDownloadResumable } from 'expo-file-system/legacy';
import { randomUUID } from 'expo-crypto';
import { createScannerPacks, type PackStorage } from './core';
import { downloadInRanges, type RangeDownloadStorage } from './rangeDownload';

const root = new Directory(Paths.document, 'cardcorpus-packs');
const file = (path: string) => new File(root, path);
const dir = (path: string) => new Directory(root, path);
async function download(uri: string, destination: string, onProgress?: (bytes: number) => void, headers: Record<string, string> = {}) {
  let lastUpdate = 0;
  const task = createDownloadResumable(uri, file(destination).uri, { headers }, progress => {
    const now = Date.now();
    if (now - lastUpdate >= 150 || progress.totalBytesWritten === progress.totalBytesExpectedToWrite) {
      lastUpdate = now;
      onProgress?.(progress.totalBytesWritten);
    }
  });
  try {
    const result = await task.downloadAsync();
    if (!result || result.status < 200 || result.status >= 300) throw new Error('Download failed');
    onProgress?.(file(destination).size);
    return result;
  } catch {
    throw new Error('Téléchargement interrompu. Les données reçues sont conservées : vérifiez la connexion puis reprenez.');
  } finally { await task.cancelAsync().catch(() => undefined); }
}
export const scannerPackRangeStorage: RangeDownloadStorage = {
  async size(path) { return file(path).exists ? file(path).size : null; },
  async remove(path) { if (file(path).exists) await file(path).delete(); },
  async create(path) { await file(path).create(); },
  async append(chunk, partial, offset) {
    const bytes = await file(chunk).bytes(); // Bounded to 4 MiB, never the full index.
    const handle = file(partial).open(FileMode.ReadWrite);
    try { handle.offset = offset; await handle.writeBytes(bytes); }
    finally { handle.close(); }
  },
  async move(from, to) { await file(from).move(file(to)); },
  async download(uri, destination, start, end, onBytes) {
    return download(uri, destination, onBytes, { Range: `bytes=${start}-${end}`, 'Accept-Encoding': 'identity' });
  },
};
const storage: PackStorage = {
  rootUri: root.uri,
  platform: Platform.OS,
  async mkdir(path) { await dir(path).create({ intermediates: true, idempotent: true }); },
  async list(path) { return dir(path).list().map(item => item.name); },
  async read(path) { return file(path).text(); },
  async write(path, value) { await file(path).write(value); },
  async move(from, to, directory) {
    if (directory) await dir(from).move(dir(to));
    else await file(from).move(file(to));
  },
  async remove(path) {
    if (file(path).exists) await file(path).delete();
    else if (dir(path).exists) await dir(path).delete();
  },
  async stat(path) { const f = file(path); return f.exists ? { bytes: f.size } : null; },
  async sha256(path) { return file(path).digest('SHA-256'); },
  async copyFrom(uri, path, onProgress, asset) {
    if (uri.startsWith('file:')) {
      await new File(uri).copy(file(path));
      onProgress?.(file(path).size);
    } else if (asset) {
      await downloadInRanges(scannerPackRangeStorage, uri, path, asset.bytes, onProgress);
    } else {
      await download(uri, path, onProgress);
    }
  },
  async freeBytes() { return Paths.availableDiskSpace; },
  uniqueId: randomUUID,
};
export const scannerPacks = createScannerPacks(storage);
export type { InstalledPack, PackProgress, PackDelivery, ScannerPackManifest } from './core';
