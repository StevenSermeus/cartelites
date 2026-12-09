import assert from 'node:assert/strict';
import { test } from 'node:test';
import { printCachedPdf } from '../src/data/printCachedPdf';

test('Android PDF stays readable after the dialog promise resolves and across repeated service reads', async () => {
  const files = new Map([['cache:label.pdf', '%PDF-1.4 label']]);
  let serviceRead: (() => string | undefined) | undefined;
  await printCachedPdf(
    'cache:label.pdf',
    'android',
    async ({ uri }) => {
      // Native printAsync resolves when opening the dialog; onWrite runs later.
      serviceRead = () => files.get(uri);
    },
    async (uri) => {
      files.delete(uri);
    },
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(serviceRead?.(), '%PDF-1.4 label');
  // Changing printer/paper can ask the same adapter to write the document again.
  assert.equal(serviceRead?.(), '%PDF-1.4 label');
});

test('iOS keeps the PDF until print completion, then removes it', async () => {
  const files = new Set(['cache:label.pdf']);
  let finish: (() => void) | undefined;
  const pending = printCachedPdf(
    'cache:label.pdf',
    'ios',
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    async (uri) => {
      files.delete(uri);
    },
  );
  assert.equal(files.has('cache:label.pdf'), true);
  finish?.();
  await pending;
  assert.equal(files.has('cache:label.pdf'), false);
});

test('print failures propagate; only iOS performs immediate cleanup', async () => {
  for (const platform of ['android', 'ios']) {
    const removed: string[] = [];
    const error = new Error('Print cancelled');
    await assert.rejects(
      printCachedPdf(
        'cache:label.pdf',
        platform,
        async () => {
          throw error;
        },
        async (uri) => {
          removed.push(uri);
        },
      ),
      (reason) => reason === error,
    );
    assert.deepEqual(removed, platform === 'ios' ? ['cache:label.pdf'] : []);
  }
});
