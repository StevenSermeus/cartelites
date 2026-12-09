import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadInRanges, type RangeDownloadStorage } from '../src/features/scanner/packs/rangeDownload';
function fixture() {
  const source = Uint8Array.from({ length: 19 }, (_, i) => i);
  const files = new Map<string, Uint8Array>();
  const requests: number[] = [];
  const io: RangeDownloadStorage = {
    async size(p) { return files.get(p)?.length ?? null; },
    async remove(p) { files.delete(p); },
    async create(p) { files.set(p, new Uint8Array()); },
    async append(chunk, partial, offset) {
      const previous = files.get(partial)!;
      assert.equal(previous.length, offset);
      files.set(partial, Uint8Array.from([...previous, ...files.get(chunk)!]));
    },
    async move(a, b) { files.set(b, files.get(a)!); files.delete(a); },
    async download(_uri, path, start, end, onBytes) {
      requests.push(start);
      const bytes = source.slice(start, end + 1);
      onBytes?.(Math.floor(bytes.length / 2));
      files.set(path, bytes);
      return { status: 206, headers: { 'Content-Range': `bytes ${start}-${end}/${source.length}` } };
    },
  };
  return { io, source, files, requests };
}
test('range downloads resume committed bytes after interruption without fetching them again', async () => {
  const s = fixture(), download = s.io.download;
  s.io.download = async (...args) => {
    if (args[2] === 8) { s.files.set(args[1], Uint8Array.of(99)); throw new Error('offline'); }
    return download(...args);
  };
  await assert.rejects(downloadInRanges(s.io, 'https://test/file', 'index', 19, undefined, 8), /offline/);
  assert.deepEqual(s.files.get('index.partial'), s.source.slice(0, 8));
  assert.equal(s.files.has('index.chunk'), false);
  assert.equal(s.files.has('index'), false);
  s.io.download = download;
  const progress: number[] = [];
  await downloadInRanges(s.io, 'https://test/file', 'index', 19, n => progress.push(n), 8);
  assert.deepEqual(s.requests, [0, 8, 16]);
  assert.equal(progress[0], 8);
  assert.equal(progress.at(-1), 19);
  assert.deepEqual(s.files.get('index'), s.source);
  assert.equal(s.files.has('index.partial'), false);
});
test('a process interrupted during append resumes from the actual durable prefix', async () => {
  const s = fixture();
  s.files.set('index.partial', s.source.slice(0, 11));
  s.files.set('index.chunk', Uint8Array.of(99));
  await downloadInRanges(s.io, 'https://test/file', 'index', 19, undefined, 8);
  assert.deepEqual(s.requests, [11]);
  assert.deepEqual(s.files.get('index'), s.source);
});
test('wrong ranges and servers ignoring Range cannot corrupt an existing prefix', async () => {
  for (const response of [
    { status: 200, headers: {} },
    { status: 206, headers: { 'Content-Range': 'bytes 0-7/19' } },
    { status: 206, headers: { 'Content-Range': 'bytes 8-15/20' } },
  ]) {
    const s = fixture();
    s.files.set('index.partial', s.source.slice(0, 8));
    s.io.download = async (_uri, p) => { s.files.set(p, s.source.slice(8, 16)); return response; };
    await assert.rejects(downloadInRanges(s.io, 'https://test/file', 'index', 19, undefined, 8), /morceau demandé/);
    assert.deepEqual(s.files.get('index.partial'), s.source.slice(0, 8));
    assert.equal(s.files.has('index'), false);
  }
});
test('oversized partial is discarded and a completed partial is promoted without downloading', async () => {
  const s = fixture();
  s.files.set('index.partial', new Uint8Array(20));
  await downloadInRanges(s.io, 'https://test/file', 'index', 19, undefined, 8);
  assert.deepEqual(s.files.get('index'), s.source);
  s.files.set('ready.partial', s.source);
  const count = s.requests.length;
  await downloadInRanges(s.io, 'https://test/file', 'ready', 19, undefined, 8);
  assert.equal(s.requests.length, count);
  assert.deepEqual(s.files.get('ready'), s.source);
});
