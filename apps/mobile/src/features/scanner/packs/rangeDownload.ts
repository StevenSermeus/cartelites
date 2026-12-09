/** Persist each completed range in a partial file. App termination loses at most
 * the current small network range, never all preceding verified ranges/assets. */
export const DOWNLOAD_CHUNK_BYTES = 4 * 1024 * 1024;
export interface RangeDownloadStorage {
  size(path: string): Promise<number | null>;
  remove(path: string): Promise<void>;
  create(path: string): Promise<void>;
  append(chunk: string, partial: string, offset: number): Promise<void>;
  move(from: string, to: string): Promise<void>;
  download(uri: string, destination: string, start: number, end: number, onBytes?: (bytes: number) => void): Promise<{ status: number; headers: Record<string, string> }>;
}
export async function downloadInRanges(io: RangeDownloadStorage, uri: string, destination: string, bytes: number, onProgress?: (bytes: number) => void, chunkBytes = DOWNLOAD_CHUNK_BYTES) {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || !Number.isSafeInteger(chunkBytes) || chunkBytes < 1) throw new Error('Taille de téléchargement invalide.');
  const partial = `${destination}.partial`, chunk = `${destination}.chunk`;
  let offset = await io.size(partial) ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > bytes) {
    await io.remove(partial);
    offset = 0;
  }
  await io.remove(chunk); // A range interrupted before validation is never appended.
  if (await io.size(partial) === null) await io.create(partial);
  onProgress?.(offset);
  while (offset < bytes) {
    const end = Math.min(bytes - 1, offset + chunkBytes - 1);
    try {
      const response = await io.download(uri, chunk, offset, end, received => {
        if (Number.isFinite(received)) onProgress?.(offset + Math.max(0, Math.min(end - offset + 1, received)));
      });
      const headers = Object.fromEntries(Object.entries(response.headers).map(([k, v]) => [k.toLowerCase(), v]));
      const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers['content-range'] ?? '');
      const exactRange = response.status === 206 && range && Number(range[1]) === offset && Number(range[2]) === end && Number(range[3]) === bytes;
      const completeSmallFile = response.status === 200 && offset === 0 && end === bytes - 1;
      if ((!exactRange && !completeSmallFile) || await io.size(chunk) !== end - offset + 1) {
        throw new Error('Le serveur n’a pas fourni le morceau demandé. Le téléchargement conservé pourra être repris.');
      }
      await io.append(chunk, partial, offset);
      offset = end + 1;
      if (await io.size(partial) !== offset) throw new Error('Écriture du téléchargement interrompue. Réessayez pour reprendre.');
      onProgress?.(offset);
    } finally { await io.remove(chunk); }
  }
  await io.move(partial, destination);
}
