import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_DOCUMENT_PAGE_READS, skipEmptyDocumentPages, type DocumentPage } from '../src/routes/documentPagination.js';
const empty = (nextCursor: string | null): DocumentPage => ({ items: [], nextCursor, isDone: nextCursor === null });

test('documents skips empty sources and preserves the first populated page and its continuation', async () => {
  const calls: (string | undefined)[] = [];
  const populated = { items: [{ id: 'ticket' }], nextCursor: 'ticket-next', isDone: false };
  const result = await skipEmptyDocumentPages(async cursor => {
    calls.push(cursor);
    return cursor === 'tickets' ? populated : empty(cursor ? 'tickets' : 'consignments');
  });
  assert.deepEqual(calls, [undefined, 'consignments', 'tickets']);
  assert.strictEqual(result, populated);
});

test('documents stops at exhaustion and starts from the requested continuation', async () => {
  const calls: (string | undefined)[] = [];
  const result = await skipEmptyDocumentPages(async cursor => { calls.push(cursor); return empty(null); }, 'existing');
  assert.deepEqual(calls, ['existing']);
  assert.deepEqual(result, empty(null));
});

test('sparse document filters have bounded reads and retain an honest continuation', async () => {
  let count = 0;
  const result = await skipEmptyDocumentPages(async () => empty(String(++count)));
  assert.equal(count, MAX_DOCUMENT_PAGE_READS);
  assert.deepEqual(result, empty(String(MAX_DOCUMENT_PAGE_READS)));
});

test('documents rejects repeated cursors including cycles', async () => {
  await assert.rejects(skipEmptyDocumentPages(async () => empty('same'), 'same'), /REPEATED_DOCUMENT_CURSOR/);
  let count = 0;
  await assert.rejects(skipEmptyDocumentPages(async () => empty(++count % 2 ? 'b' : 'a'), 'a'), /REPEATED_DOCUMENT_CURSOR/);
  assert.equal(count, 2);
});

test('documents propagates query/account failures and cancellation without returning earlier empty data', async () => {
  for (const reason of [new Error('ACCOUNT_MISMATCH'), new Error('transport unavailable')]) {
    let count = 0;
    await assert.rejects(skipEmptyDocumentPages(async () => { if (++count === 2) throw reason; return empty('next'); }), error => error === reason);
    assert.equal(count, 2);
  }
  const controller = new AbortController();
  const reason = new Error('cancelled');
  let count = 0;
  await assert.rejects(skipEmptyDocumentPages(async () => { count++; controller.abort(reason); return empty('next'); }, undefined, controller.signal), error => error === reason);
  assert.equal(count, 1);
  await assert.rejects(skipEmptyDocumentPages(async () => { count++; return empty(null); }, undefined, controller.signal), error => error === reason);
  assert.equal(count, 1);
});
