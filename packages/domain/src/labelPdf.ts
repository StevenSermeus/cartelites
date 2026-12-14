import type { LabelEntry } from './cardLabels';
import {
  labelPaper,
  layoutStrips,
  type LabelFormat,
  type MeasureText,
  type StripLayout,
} from './labelLayout';

/** 1-bit DeviceGray image (1 = white), rows padded to whole bytes. */
export type LabelPdfLogo = { width: number; height: number; aspectRatio: number; bitsHex: string };

// Standard Adobe AFM advance widths (1/1000 em) for ASCII 32–126.
const regular = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const bold = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667,
  611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556,
  278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** Maps text to WinAnsi bytes; accented letters keep their glyph, unsupported characters become '?'. */
function winAnsi(text: string) {
  const bytes: number[] = [];
  for (const character of text) {
    const code = character.codePointAt(0) ?? 63;
    if (code === 0x2013 || code === 0x2014) bytes.push(code === 0x2013 ? 0x96 : 0x97);
    else if (code === 0x2019) bytes.push(0x92);
    else if (code === 0x2026) bytes.push(0x85);
    else if (code === 0x20ac) bytes.push(0x80);
    else if (code === 0x202f || code === 0x00a0) bytes.push(0xa0);
    else if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa1 && code <= 0xff)) bytes.push(code);
    else bytes.push(63);
  }
  return bytes;
}
function advance(byte: number, table: number[]) {
  if (byte >= 0x20 && byte <= 0x7e) return table[byte - 0x20];
  if (byte === 0x96) return 556;
  if (byte === 0x97) return 1000;
  if (byte === 0x92) return 222;
  if (byte === 0x85) return 1000;
  if (byte === 0x80) return 556;
  if (byte === 0xa0) return 278;
  // Latin-1 letters: width of their unaccented base letter, else a wide default.
  const base = String.fromCharCode(byte).normalize('NFD').charCodeAt(0);
  return base >= 0x20 && base <= 0x7e ? table[base - 0x20] : 667;
}
/** Exact Helvetica widths in millimetres, matching the fonts used in the PDF. */
export const measureHelvetica: MeasureText = (text, size, isBold) =>
  (winAnsi(text).reduce((sum, byte) => sum + advance(byte, isBold ? bold : regular), 0) / 1000) *
  size;

const pt = (mm: number) => ((mm * 72) / 25.4).toFixed(3);
const hex = (text: string) =>
  `<${winAnsi(text)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}>`;

function pageContent(strip: StripLayout) {
  const height = labelPaper.stripHeight,
    y = (mm: number) => pt(height - mm);
  const ops: string[] = ['0 g 0 G'];
  // A short central cut mark stays visible within the printer's feed margins.
  ops.push(
    `0.425 w ${pt(labelPaper.stickerWidth)} ${y(height / 2 - 1)} m ${pt(labelPaper.stickerWidth)} ${y(height / 2 + 1)} l S`,
  );
  for (const sticker of strip.stickers) {
    const { qr } = sticker,
      quiet = labelPaper.quietModules,
      rects: string[] = [];
    for (let row = 0; qr && row < qr.size; row++)
      for (let col = 0; col < qr.size; col++)
        if (qr.dark[row * qr.size + col])
          rects.push(
            `${pt(qr.x + (col + quiet) * qr.module)} ${y(qr.y + (row + quiet + 1) * qr.module)} ${pt(qr.module)} ${pt(qr.module)} re`,
          );
    if (rects.length) ops.push(`${rects.join('\n')} f`);
    ops.push(
      `BT /F2 ${pt(sticker.name.size)} Tf ${pt(sticker.name.x)} ${y(sticker.name.baseline)} Td ${hex(sticker.name.text)} Tj ET`,
    );
    if (sticker.identifier)
      ops.push(
        `BT /F2 ${pt(sticker.identifier.size)} Tf ${pt(sticker.identifier.x)} ${y(sticker.identifier.baseline)} Td ${hex(sticker.identifier.text)} Tj ET`,
      );
    ops.push(
      `BT /F2 ${pt(sticker.price.size)} Tf ${pt(sticker.price.x)} ${y(sticker.price.baseline)} Td ${hex(sticker.price.text)} Tj ET`,
    );
    ops.push(
      `BT /F1 ${pt(sticker.condition.size)} Tf ${pt(sticker.condition.x)} ${y(sticker.condition.baseline)} Td ${hex(sticker.condition.text)} Tj ET`,
    );
    if (sticker.logo)
      ops.push(
        `q ${pt(sticker.logo.width)} 0 0 ${pt(sticker.logo.height)} ${pt(sticker.logo.x)} ${y(sticker.logo.y + sticker.logo.height)} cm /Logo Do Q`,
      );
  }
  return ops.join('\n');
}

/** One 62 × 23 mm page per strip, at 100 % scale. Returns the strips so callers can list what is printed. */
export function createLabelPdf(
  entries: readonly LabelEntry[],
  siteOrigin: string,
  logo: LabelPdfLogo | null,
  format: LabelFormat = 'full',
) {
  if (format === 'priceCondition') logo = null;
  const strips = layoutStrips(
    entries,
    siteOrigin,
    measureHelvetica,
    logo ? { href: 'pdf:logo', aspectRatio: logo.aspectRatio } : null,
    format,
  );
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    logo
      ? `<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceGray /BitsPerComponent 1 /Filter /ASCIIHexDecode /Length ${logo.bitsHex.length + 1} >>\nstream\n${logo.bitsHex}>\nendstream`
      : '<< >>',
  ];
  const pages: number[] = [];
  const media = `[0 0 ${pt(labelPaper.stripWidth)} ${pt(labelPaper.stripHeight)}]`;
  for (const strip of strips) {
    const content = pageContent(strip);
    objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    const contentId = objects.length;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox ${media} /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${logo ? ' /XObject << /Logo 5 0 R >>' : ''} >> /Contents ${contentId} 0 R >>`,
    );
    pages.push(objects.length);
  }
  objects[1] = `<< /Type /Pages /Kids [${pages.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { pdf, strips };
}
