import test from 'node:test';
import assert from 'node:assert/strict';
import { createScannerUpdates, scannerUpdateError } from '../src/features/scanner/packUpdates';
import type { InstalledPack, PackDelivery } from '../src/features/scanner/packs/core';
const installed = { rootUri: 'file:///active/', manifest: { id: 'release-a' } } as InstalledPack;
const delivery = (releaseId: string, token: string) =>
  ({
    releaseId,
    manifestUri: `https://r2.example/manifest.json?signature=${token}`,
    manifestSha256: 'a'.repeat(64),
    assets: {},
    expiresAt: new Date(Date.now() + 60000).toISOString(),
  }) as PackDelivery;
test('checking updates leaves the offline pack untouched and compares exact release identity', async () => {
  let writes = 0;
  let release = 'release-a';
  const updates = createScannerUpdates({
    latest: async () => delivery(release, 'check'),
    active: async () => installed,
    install: async () => {
      writes++;
      return installed;
    },
  });
  assert.deepEqual(await updates.check(), { releaseId: 'release-a', updateAvailable: false });
  release = 'release-b';
  assert.deepEqual(await updates.check(), { releaseId: 'release-b', updateAvailable: true });
  assert.equal(writes, 0);
});
test('installation fetches fresh authenticated delivery URLs after an earlier check', async () => {
  let fetches = 0;
  let received: PackDelivery | undefined;
  const updates = createScannerUpdates({
    latest: async () => delivery('release-b', String(++fetches)),
    active: async () => installed,
    install: async (input) => {
      received = input;
      return installed;
    },
  });
  await updates.check();
  await updates.install();
  assert.equal(fetches, 2);
  assert.equal(received?.manifestUri, 'https://r2.example/manifest.json?signature=2');
});
test('network check failure never calls installer or changes offline data', async () => {
  let writes = 0;
  const updates = createScannerUpdates({
    latest: async () => {
      throw new Error('offline');
    },
    active: async () => installed,
    install: async () => {
      writes++;
      return installed;
    },
  });
  await assert.rejects(updates.check(), /offline/);
  assert.equal(writes, 0);
});
test('an incompatible installed pack does not prevent discovering its replacement', async () => {
  const updates = createScannerUpdates({
    latest: async () => delivery('release-b', 'new'),
    active: async () => {
      throw new Error('incompatible');
    },
    install: async () => installed,
  });
  assert.deepEqual(await updates.check(), { releaseId: 'release-b', updateAvailable: true });
});
test('unpublished pack has an actionable localized message', () => {
  assert.match(
    scannerUpdateError(
      Object.assign(new Error('SCANNER_PACK_NOT_PUBLISHED'), {
        code: 'SCANNER_PACK_NOT_PUBLISHED',
      }),
    ),
    /Aucun pack scanner/,
  );
});
