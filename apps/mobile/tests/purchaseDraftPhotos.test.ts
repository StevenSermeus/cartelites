import test from 'node:test';
import assert from 'node:assert/strict';
import { persistDraftPhoto, rebaseDraftPhoto } from '../src/data/purchaseDraftPhotos';
const scope = 'a'.repeat(64),
  filename = 'photo-' + 'b'.repeat(64);
const storage = `file:///var/mobile/Containers/Data/Application/NEW/Documents/purchase-drafts/${scope}/`;
const old = `/var/mobile/Containers/Data/Application/OLD/Documents/purchase-drafts/${scope}/${filename}`;
const photo = { uri: old, name: 'carte.jpg', mimeType: 'image/jpeg' };
test('rebases iOS durable photos within the same account only', () => {
  assert.equal(rebaseDraftPhoto(old, storage), storage + filename);
  assert.equal(rebaseDraftPhoto('file://' + old, storage), storage + filename);
  assert.equal(
    rebaseDraftPhoto(old.replace(scope, 'c'.repeat(64)), storage),
    old.replace(scope, 'c'.repeat(64)),
  );
  assert.equal(rebaseDraftPhoto('file:///cache/photo.jpg', storage), 'file:///cache/photo.jpg');
});
test('existing relocated photo is reused; missing photo retained without blocking metadata save', async () => {
  const io = {
    exists: async (uri: string) => uri === storage + filename,
    hash: async () => 'hash',
    copy: async () => {
      throw Error('Must not copy');
    },
  };
  assert.deepEqual(await persistDraftPhoto(photo, storage, io), {
    photo: { ...photo, uri: storage + filename },
    missing: false,
  });
  const missing = await persistDraftPhoto(photo, storage, { ...io, exists: async () => false });
  assert.equal(missing.missing, true);
  assert.equal(missing.photo.name, photo.name);
  assert.equal(missing.photo.uri, storage + filename);
});
test('temporary photo copied only when destination is absent; I/O failures remain errors', async () => {
  const temp = { ...photo, uri: 'file:///cache/new.jpg' };
  const copies: string[][] = [];
  const io = {
    exists: async (uri: string) => uri === temp.uri,
    hash: async () => 'hash',
    copy: async (from: string, to: string) => {
      copies.push([from, to]);
    },
  };
  assert.equal((await persistDraftPhoto(temp, storage, io)).missing, false);
  assert.deepEqual(copies, [[temp.uri, storage + 'photo-hash']]);
  await assert.rejects(
    persistDraftPhoto(temp, storage, {
      ...io,
      copy: async () => {
        throw Error('disk full');
      },
    }),
    /disk full/,
  );
});
