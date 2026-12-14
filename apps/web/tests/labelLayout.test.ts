import assert from 'node:assert/strict';
import test from 'node:test';
import jsQR from 'jsqr';
import {
  estimateText,
  labelPaper,
  layoutStrips,
  type StickerLayout,
  type StripLayout,
} from '../../../packages/domain/src/labelLayout';
import type { LabelEntry } from '../../../packages/domain/src/cardLabels';

const site = 'https://cartelites.be';
const entries: LabelEntry[] = [
  {
    itemId: 'a',
    publicId: 'abcd2345',
    name: 'Pikachu',
    identifier: '025/165',
    priceCents: 1250,
    condition: 'NM',
  },
  {
    itemId: 'b',
    publicId: 'wxyz6789',
    name: 'Pikachu',
    priceCents: 129999,
    condition: 'Collect Aura 9.5',
  },
  { itemId: 'c', publicId: 'mnpq2345', name: 'Dracaufeu', priceCents: null, condition: 'PSA 10' },
];
const logo = { href: 'data:image/png;base64,', aspectRatio: 1536 / 1024 };
const dot = 25.4 / labelPaper.dpi;

/** Rasterises a strip's QR codes at printer resolution (300 dpi) and decodes each 31 mm half. */
function decodeHalves(strip: StripLayout) {
  const width = Math.round(labelPaper.stripWidth / dot),
    height = Math.round(labelPaper.stripHeight / dot);
  const pixels = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const sticker of strip.stickers) {
    const { qr } = sticker,
      quiet = labelPaper.quietModules;
    assert.ok(qr);
    for (let row = 0; row < qr.size; row++)
      for (let col = 0; col < qr.size; col++) {
        if (!qr.dark[row * qr.size + col]) continue;
        const x0 = Math.round((qr.x + (col + quiet) * qr.module) / dot),
          y0 = Math.round((qr.y + (row + quiet) * qr.module) / dot);
        const x1 = Math.round((qr.x + (col + quiet + 1) * qr.module) / dot),
          y1 = Math.round((qr.y + (row + quiet + 1) * qr.module) / dot);
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++)
            pixels.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
      }
  }
  return [0, 1].map((side) => {
    const sticker = strip.stickers[side];
    if (!sticker) return null;
    const start = Math.round(sticker.x / dot);
    const cropWidth = Math.round(labelPaper.stickerWidth / dot);
    const crop = new Uint8ClampedArray(cropWidth * height * 4);
    for (let y = 0; y < height; y++)
      crop.set(pixels.subarray((y * width + start) * 4, (y * width + start + cropWidth) * 4), y * cropWidth * 4);
    return jsQR(crop, cropWidth, height)?.data ?? null;
  });
}
function assertInside(sticker: StickerLayout) {
  const left = sticker.x,
    right = sticker.x + labelPaper.stickerWidth;
  const { qr, price, condition, textArea } = sticker;
  assert.ok(qr);
  assert.ok(
    qr.x >= left + 1 - 1e-9 &&
      qr.y >= labelPaper.verticalMargin - 1e-9 &&
      qr.y + qr.box <= labelPaper.stripHeight - labelPaper.verticalMargin + 1e-9,
  );
  assert.ok(qr.module >= 2 * dot, 'module of at least two printer dots');
  // Text stays outside the QR quiet zone, beside it or in the footer below it.
  assert.ok(textArea.x >= qr.x + qr.box || textArea.y >= qr.y + qr.box);
  for (const text of [sticker.name, sticker.identifier, price, condition].filter(
    (value): value is NonNullable<typeof value> => !!value,
  )) {
    assert.ok(
      text.x >= textArea.x && text.x + text.width <= textArea.x + textArea.width + 1e-9,
      `${text.text} fits its half`,
    );
    assert.ok(text.x + text.width <= right - 1 + 1e-9);
    assert.ok(
      text.baseline - text.size * 0.8 >= textArea.y - 1e-9 &&
        text.baseline + text.size * 0.2 <= textArea.y + textArea.height + 1e-9,
    );
  }
  assert.ok(
    price.baseline < condition.baseline ||
      (price.baseline === condition.baseline && price.x + price.width < condition.x),
    'text lines do not overlap',
  );
  assert.ok(price.size >= condition.size);
  if (sticker.logo) {
    const l = sticker.logo;
    assert.ok(l.x >= qr.x + qr.box && l.x + l.width <= textArea.x + textArea.width + 1e-9);
    assert.ok(
      l.y >= condition.baseline + condition.size * 0.2 - 1e-9 || l.y + l.height <= textArea.y,
      'logo does not overlap text',
    );
    assert.ok(
      l.y >= labelPaper.verticalMargin &&
        l.y + l.height <= labelPaper.stripHeight - labelPaper.verticalMargin + 1e-9,
    );
    assert.ok(Math.abs(l.width / l.height - logo.aspectRatio) < 1e-9, 'original proportions');
  }
}

for (const variant of [
  { name: 'without logo', logo: null },
  { name: 'with logo', logo },
]) {
  test(`three copies at real size ${variant.name}: 2 + 1 stickers, everything fits and each QR opens its own card`, () => {
    const strips = layoutStrips(entries, site, estimateText, variant.logo);
    assert.equal(strips.length, 2);
    assert.deepEqual(
      strips.map((strip) => strip.stickers.map((sticker) => sticker.entry.itemId)),
      [['a', 'b'], ['c']],
    );
    assert.deepEqual(
      strips[0].stickers.map((sticker) => sticker.x),
      [0, 31],
    );
    for (const strip of strips) for (const sticker of strip.stickers) assertInside(sticker);
    for (const strip of strips)
      for (const sticker of strip.stickers)
        assert.ok(
          sticker.qr && sticker.qr.module >= 3 * dot,
          'standard card URLs retain at least three printer dots per QR module',
        );
    assert.deepEqual(decodeHalves(strips[0]), [`${site}/c/abcd2345`, `${site}/c/wxyz6789`]);
    assert.deepEqual(decodeHalves(strips[1]), [`${site}/c/mnpq2345`, null]);
    assert.equal(strips[1].stickers[0].price.text, 'Sur demande');
    if (variant.logo)
      assert.ok(strips.flatMap((strip) => strip.stickers).some((sticker) => sticker.logo));
    else assert.ok(strips.flatMap((strip) => strip.stickers).every((sticker) => !sticker.logo));
  });
}

test('the logo is kept on every sticker of a batch unless it would be unreadable or shrink the text', () => {
  const strips = layoutStrips(entries, site, estimateText, logo);
  assert.ok(
    strips.flatMap((strip) => strip.stickers).every((sticker) => sticker.logo),
    'long prices are width-bound with or without the logo',
  );
  const plain = layoutStrips(entries, site, estimateText, null);
  strips
    .flatMap((strip) => strip.stickers)
    .forEach((sticker, index) => {
      const reference = plain.flatMap((strip) => strip.stickers)[index];
      assert.ok(sticker.price.size >= Math.min(reference.price.size, 2.6) - 1e-9);
      assert.ok(sticker.condition.size >= Math.min(reference.condition.size, 1.8) - 1e-9);
    });
  // A banner-shaped logo would be too small to read in the free space.
  const [wide] = layoutStrips([entries[0]], site, estimateText, {
    href: 'data:image/png;base64,',
    aspectRatio: 8,
  });
  assert.equal(wide.stickers[0].logo, undefined);
  assertInside(wide.stickers[0]);
});

test('the QR encodes exactly the shared URL', () => {
  const [strip] = layoutStrips([entries[0]], 'https://cartelites.be/', estimateText);
  assert.equal(strip.stickers[0].url, 'https://cartelites.be/c/abcd2345');
});

test('adding a collector number or a logo never shrinks the QR', () => {
  const plain = layoutStrips(entries, site, estimateText);
  const branded = layoutStrips(entries, site, estimateText, logo);
  for (let i = 0; i < plain.length; i++) {
    for (let j = 0; j < plain[i].stickers.length; j++) {
      assert.equal(branded[i].stickers[j].qr?.box, plain[i].stickers[j].qr?.box);
      assert.ok((plain[i].stickers[j].qr?.module ?? 0) >= 4 * dot);
      assert.ok((plain[i].stickers[j].qr?.box ?? 0) >= 14);
    }
  }
  assert.equal(plain[0].stickers[0].identifier?.text, '025/165');
});
