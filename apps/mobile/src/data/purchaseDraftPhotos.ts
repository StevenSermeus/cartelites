import type { AttachmentFile } from './apiRepository';

// Only rebase durable draft photos within the same account scope. Never arbitrary files.
export function rebaseDraftPhoto(uri: string, storage: string): string {
  const scope = storage.match(/\/purchase-drafts\/([a-f0-9]{64})\/$/)?.[1];
  const old = uri.match(
    /^(?:file:\/\/)?\/.*\/Documents\/purchase-drafts\/([a-f0-9]{64})\/(photo-[a-f0-9]{64})$/,
  );
  return scope && old?.[1] === scope ? storage + old[2] : uri;
}
export async function persistDraftPhoto(
  photo: AttachmentFile,
  storage: string,
  io: {
    exists(uri: string): Promise<boolean>;
    hash(uri: string): Promise<string>;
    copy(from: string, to: string): Promise<unknown>;
  },
): Promise<{ photo: AttachmentFile; missing: boolean }> {
  const uri = rebaseDraftPhoto(photo.uri, storage);
  const destination = uri.startsWith(storage) ? uri : `${storage}photo-${await io.hash(uri)}`;
  if (await io.exists(destination))
    return { photo: { ...photo, uri: destination }, missing: false };
  if (!(await io.exists(uri))) return { photo: { ...photo, uri }, missing: true };
  if (uri !== destination) await io.copy(uri, destination);
  return { photo: { ...photo, uri: destination }, missing: false };
}
