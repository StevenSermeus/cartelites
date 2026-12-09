import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, exportCsv, collectExport } from '../src/exportCsv';
test('CSV preserves unknown values and escapes formulas and quotes', () => {
  assert.equal(csvCell(null), '""');
  assert.equal(csvCell(' =HYPERLINK("bad")'), '"\' =HYPERLINK(""bad"")"');
  assert.equal(csvCell(-12), '"-12"');
  assert.equal(csvCell('line\nnext'), '"line\nnext"');
  assert.match(
    exportCsv([{ reference: 'R1', items: [{ name: 'Card', purchasePriceCents: null }] }]),
    /item.purchasePriceCents/,
  );
});
test('exports traverse empty intermediate pages and refuse cursor cycles', async () => {
  let index = 0;
  const rows = await collectExport(
    async <T>() =>
      [
        { items: [], nextCursor: 'next', isDone: false },
        { items: [{ id: 1 }], nextCursor: null, isDone: true },
      ][index++] as T,
    'sales',
    () => {},
  );
  assert.deepEqual(rows, [{ id: 1 }]);
  await assert.rejects(
    collectExport(
      async <T>() => ({ items: [], nextCursor: 'cycle', isDone: false }) as T,
      'sales',
      () => {},
    ),
    /incomplet/,
  );
});
