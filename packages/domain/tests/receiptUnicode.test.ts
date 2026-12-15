import assert from 'node:assert/strict';
import test from 'node:test';
import { PdfUnicodeText, wrapPdfText } from '@tcg-marge/pdf-text';
import { createConsignmentDocumentPdf as apiDocument } from '../../../apps/api/src/receipts/consignmentDocument';
import { createConsignmentReceiptPdf as apiConsignment } from '../../../apps/api/src/receipts/consignmentReceipt';
import { createPurchaseReceiptPdf as apiPurchase } from '../../../apps/api/src/receipts/purchaseReceipt';
import { brand } from '../../../branding/brand';
import { legal } from '../../../branding/legal';
import { createConsignmentDocumentPdf } from '../src/consignmentDocument';
import { createConsignmentReceiptPdf } from '../src/consignmentReceipt';
import { createPurchaseReceiptPdf } from '../src/purchaseReceipt';

const logo = { width: 1, height: 1, jpegHex: 'ffd8ffd9' };
const identity = { brand, legal };
const names = ['ピカチュウ ex', 'リザードン', '喷火龙 宝可梦', '噴火龍 寶可夢', '𠮷田'];
const input = {
  reference: 'R-UNICODE',
  occurredAt: 1795000000000,
  client: { name: '山田 太郎', address: '東京都 / 臺北市' },
  buyerNote: '未開封 日本語',
  notes: '未開封 日本語',
  items: names.map((name) => ({
    name,
    series: 'ポケモン / 宝可梦',
    identifier: '025/165',
    language: 'ja',
    condition: 'NM',
    marketValueCents: 1000,
    discountPercent: 80,
    purchasePriceCents: 800,
    askingPriceCents: 1000,
    agreedPriceCents: 1000,
    commissionRateBps: 2000,
  })),
};

/** Read the generated page text through the actual embedded font ToUnicode mappings. */
function extract(pdf: string) {
  const objects = new Map(
    [...pdf.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)].map((m) => [m[1], m[2]]),
  );
  const fonts = new Map<string, Map<string, string>>();
  for (const object of objects.values()) {
    const name = object.match(/\/Name \/(U\d+)/)?.[1];
    const cmapId = object.match(/\/ToUnicode (\d+) 0 R/)?.[1];
    if (!name || !cmapId) continue;
    const map = new Map<string, string>();
    for (const chunk of objects.get(cmapId)!.matchAll(/beginbfchar\n([\s\S]*?)\nendbfchar/g))
      for (const row of chunk[1].matchAll(/<([a-f0-9]{2})> <([a-f0-9]+)>/g))
        map.set(
          row[1],
          String.fromCharCode(...row[2].match(/.{4}/g)!.map((hex) => parseInt(hex, 16))),
        );
    fonts.set(name, map);
  }
  let result = '';
  for (const object of objects.values()) {
    if (!object.includes(' Tf ')) continue;
    let font = 'F1';
    for (const token of object.matchAll(/\/(F1|F2|U\d+) [\d.]+ Tf|<([a-f0-9]*)> Tj/g)) {
      if (token[1]) {
        font = token[1];
        continue;
      }
      for (const byte of token[2].match(/.{2}/g) ?? [])
        result += fonts.has(font)
          ? fonts.get(font)!.get(byte)
          : String.fromCharCode(parseInt(byte, 16));
    }
  }
  return result;
}

for (const [label, purchase, deposit, document] of [
  [
    'domain/mobile',
    createPurchaseReceiptPdf,
    createConsignmentReceiptPdf,
    createConsignmentDocumentPdf,
  ],
  ['API', apiPurchase, apiConsignment, apiDocument],
] as const)
  test(`${label}: purchase, deposit and other receipts embed searchable CJK glyphs`, () => {
    const pdfs = [
      purchase(input, logo, identity),
      deposit(input, logo, identity),
      document(
        {
          ...input,
          title: 'Bordereau',
          lines: names.map((name) => ({ label: name, detail: '日本語 中文' })),
          totals: ['Total : 40 EUR'],
          notes: [],
        },
        logo,
        identity,
      ),
    ];
    for (const pdf of pdfs) {
      const content = extract(pdf);
      for (const name of names) assert.ok(content.includes(name), `missing ${name}`);
      assert.ok(content.includes('山田 太郎'));
      assert.ok(!content.includes('?'));
      assert.match(pdf, /\/Subtype \/Type3/);
      assert.match(pdf, /\/CharProcs/);
      assert.ok(
        [...pdf].every((c) => c.charCodeAt(0) < 128),
        'safe for existing ASCII/base64 delivery',
      );
      const xref = Number(pdf.match(/startxref\n(\d+)/)?.[1]);
      assert.equal(pdf.slice(xref, xref + 4), 'xref');
      assert.ok(pdf.length < 200_000, 'embed used outlines, not the entire CJK font');
    }
  });

test('CJK wrapping accounts for full-width glyphs and preserves supplementary characters', () => {
  const text = 'ピカチュウ喷火龙噴火龍𠮷田'.repeat(12);
  const lines = wrapPdfText(text, 20);
  assert.equal(lines.join(''), text);
  assert.ok(lines.every((line) => [...line].length <= 10));
});

test('documents exceeding 255 distinct Unicode glyphs use separate embedded subsets', () => {
  const text = Array.from({ length: 270 }, (_, i) => String.fromCodePoint(0x4e00 + i)).join('');
  const fonts = new PdfUnicodeText();
  const commands = fonts.draw(text, 0, 0, 9);
  const objects = [`${fonts.resources}\nstream\n${commands}\nendstream`];
  fonts.finish(objects);
  const pdf = objects.map((object, i) => `${i + 1} 0 obj\n${object}\nendobj`).join('\n');
  assert.equal(extract(pdf), text);
  assert.equal((pdf.match(/\/Subtype \/Type3/g) ?? []).length, 2);
});

test('pasted invisible characters and narrow spaces do not prevent receipt generation', () => {
  const dirty = {
    ...input,
    client: { name: '山田\u200b 太郎\ufeff', address: 'Tokyo\u202f/\u200e東京都' },
    items: [{ ...input.items[0], name: 'デオキシス\u200b ★\ufe0f', gradingNotes: 'FR\u2060 / JP' }],
  };
  for (const create of [apiPurchase, createPurchaseReceiptPdf]) {
    const pdf = create(dirty, logo, identity);
    assert.ok(pdf.startsWith('%PDF'));
    assert.match(extract(pdf), /デオキシス ★/);
  }
  assert.doesNotThrow(() => new PdfUnicodeText().draw('1\u202f200\tEUR\n', 0, 0, 10));
});

test('symbol fallback embeds visible glyphs and preserves emoji during text extraction', () => {
  const names = ['Deoxys 🔥 ✨ 🃏', 'ピカチュウ ⚡ 🏆', '噴火龍 💎 ✅'];
  const symbolInput = { ...input, items: names.map((name) => ({ ...input.items[0], name })) };
  for (const create of [apiPurchase, createPurchaseReceiptPdf]) {
    const pdf = create(symbolInput, logo, identity);
    const text = extract(pdf);
    for (const name of names) assert.ok(text.includes(name), name);
    assert.ok(pdf.includes('<d83ddd25>')); // Original U+1F525 in ToUnicode, not a replacement.
  }
});
