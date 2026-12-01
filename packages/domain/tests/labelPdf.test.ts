import assert from 'node:assert/strict';
import test from 'node:test';
import { createLabelPdf, measureHelvetica } from '../src/labelPdf';
import { labelLogo } from '../../../branding/labelLogoData';
import type { LabelEntry } from '../src/cardLabels';

const entries: LabelEntry[] = [
  { itemId: 'a', publicId: 'abcd2345', name: 'Pikachu', priceCents: 1250, condition: 'NM' },
  { itemId: 'b', publicId: 'wxyz6789', name: 'Pikachu', priceCents: 12999, condition: 'PSA 10' },
  { itemId: 'c', publicId: 'mnpq2345', name: 'Dracaufeu', priceCents: 450, condition: 'Scellé' },
];

test('label PDF has one 62 × 20 mm page per strip, with the logo and valid cross-references', () => {
  const { pdf, strips } = createLabelPdf(entries, 'https://cartelites.be', labelLogo);
  assert.deepEqual(strips.map(strip => strip.stickers.map(sticker => sticker.entry.itemId)), [['a', 'b'], ['c']]);
  assert.match(pdf, /\/Type \/Pages \/Kids \[\d+ 0 R \d+ 0 R\] \/Count 2/);
  assert.equal(pdf.match(/\/MediaBox \[0 0 175\.748 56\.693\]/g)?.length, 2);
  assert.equal(pdf.match(/\/Logo Do/g)?.length, 3);
  assert.match(pdf, /\/BitsPerComponent 1/);
  assert.ok(/^[\x00-\x7f]*$/.test(pdf), 'pure ASCII, byte offsets equal string offsets');
  const xref = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
  assert.equal(pdf.slice(xref, xref + 4), 'xref');
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map(match => Number(match[1]));
  offsets.forEach((offset, index) => assert.ok(pdf.startsWith(`${index + 1} 0 obj`, offset)));
  // Euro and the narrow no-break space of fr-BE formatting are encoded in WinAnsi.
  assert.match(pdf, /<31322c3530a080>/);
});

test('Helvetica metrics drive the fit, so prices and conditions stay inside their half', () => {
  assert.equal(measureHelvetica('10', 1, false), 1.112);
  const { strips } = createLabelPdf([{ ...entries[0], priceCents: 129999, condition: 'Collect Aura 9.5' }], 'https://cartelites.be', labelLogo);
  const [sticker] = strips[0].stickers;
  for (const text of [sticker.price, sticker.condition])
    assert.ok(text.x + measureHelvetica(text.text, text.size, text === sticker.price) <= sticker.textArea.x + sticker.textArea.width + 1e-9);
});

test('without logo no image is referenced', () => {
  const { pdf } = createLabelPdf(entries.slice(0, 1), 'https://cartelites.be', null);
  assert.doesNotMatch(pdf, /\/Logo/);
  assert.match(pdf, /\/Count 1/);
});
