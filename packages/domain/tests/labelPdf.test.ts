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

test('approved thermal layout keeps a large logo beside a three-dot QR and text below', () => {
  const { strips } = createLabelPdf(entries.slice(0, 2), 'https://cartelites.be', labelLogo);
  for (const sticker of strips[0].stickers) {
    assert.ok(sticker.logo);
    assert.ok(sticker.qr);
    assert.ok(sticker.logo.width >= 14 && sticker.logo.height >= 9);
    assert.ok(sticker.qr.module >= 3 * 25.4 / 300);
    assert.ok(sticker.logo.x >= sticker.qr.x + sticker.qr.box);
    assert.ok(sticker.textArea.y >= sticker.qr.y + sticker.qr.box);
    assert.ok(sticker.textArea.y >= sticker.logo.y + sticker.logo.height);
    assert.equal(sticker.price.baseline, sticker.condition.baseline);
    assert.ok(sticker.price.x + sticker.price.width < sticker.condition.x);
  }
});

test('label PDF has one 62 × 23 mm page per strip, with the logo and valid cross-references', () => {
  const { pdf, strips } = createLabelPdf(entries, 'https://cartelites.be', labelLogo);
  assert.deepEqual(strips.map(strip => strip.stickers.map(sticker => sticker.entry.itemId)), [['a', 'b'], ['c']]);
  assert.match(pdf, /\/Type \/Pages \/Kids \[\d+ 0 R \d+ 0 R\] \/Count 2/);
  assert.equal(pdf.match(/\/MediaBox \[0 0 175\.748 65\.197\]/g)?.length, 2);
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


test('price and condition only omits QR and logo and centers readable text inside each label', () => {
  const simpleEntries = [...entries, { ...entries[0], priceCents: null, condition: 'Collect Aura 9.5' }];
  const { pdf, strips } = createLabelPdf(simpleEntries, '', labelLogo, 'priceCondition');
  assert.equal(strips.length, 2);
  assert.doesNotMatch(pdf, /\/Logo|\/Subtype \/Image| re\n/);
  for (const sticker of strips.flatMap(strip => strip.stickers)) {
    assert.equal(sticker.qr, null);
    assert.equal(sticker.logo, undefined);
    assert.equal(sticker.url, '');
    const area = sticker.textArea;
    for (const text of [sticker.price, sticker.condition]) {
      assert.ok(text.x >= area.x - 1e-9 && text.x + text.width <= area.x + area.width + 1e-9);
      assert.ok(text.baseline - text.size * 0.8 >= area.y);
      assert.ok(text.baseline + text.size * 0.2 <= area.y + area.height);
      assert.ok(Math.abs(text.x + text.width / 2 - (area.x + area.width / 2)) < 1e-9);
    }
    assert.ok(sticker.price.baseline + sticker.price.size * 0.2 < sticker.condition.baseline - sticker.condition.size * 0.8);
  }
  assert.ok(strips[0].stickers[0].price.size >= 5);
});

 test('card names fit above all content, with readable truncation for long names', () => {
  for (const format of ['full', 'priceCondition'] as const) {
    const { strips, pdf } = createLabelPdf([
      entries[0], { ...entries[1], name: 'Méga Dracaufeu ex — Édition spéciale très longue' },
    ], 'https://cartelites.be', labelLogo, format);
    const [short, long] = strips[0].stickers;
    assert.equal(short.name.text, 'Pikachu');
    assert.ok(long.name.text.endsWith('…'));
    assert.ok(long.name.size >= 1.9);
    assert.match(pdf, /85>/, 'PDF encodes the ellipsis');
    for (const sticker of strips[0].stickers) {
      const nameBottom = sticker.name.baseline + sticker.name.size * 0.2;
      assert.ok(sticker.name.x + sticker.name.width <= sticker.x + 30);
      assert.ok(nameBottom < sticker.textArea.y);
      if (sticker.qr) assert.ok(nameBottom < sticker.qr.y);
      if (sticker.logo) assert.ok(nameBottom < sticker.logo.y);
    }
  }
});
