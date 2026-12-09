import QRCode from 'qrcode';
import { formatLabelPrice, publicCardUrl, type LabelEntry } from './cardLabels';

/**
 * Brother QL-700 / QL-600B / QL-800, DK-22205 continuous 62 mm white roll: one 62 × 23 mm page per strip,
 * two 31 × 23 mm stickers per strip. All values are millimetres at 100 % scale.
 */
export const labelPaper = {
  stripWidth: 62,
  stripHeight: 23,
  stickerWidth: 31,
  dpi: 300,
  // Printable area of the 62 mm roll is about 58.9 mm; keep the outer edges clear.
  edgeMargin: 1.6,
  // Margin on each side of the 31 mm hand-cut line.
  splitMargin: 1,
  // QL-700 ptouch-ql declares 8.4 pt (2.96 mm) unprintable at top/bottom.
  verticalMargin: 3.2,
  quietModules: 4,
  textGap: 0.4,
} as const;
const dot = 25.4 / labelPaper.dpi;
const limits = {
  noLogo: { price: 5.2, condition: 3.4 },
  withLogo: { price: 4.2, condition: 2.8 },
  minPrice: 2.6,
  minCondition: 1.8,
  minLogoHeight: 3.5,
  lineGap: 0.8,
} as const;

/** Width in millimetres of `text` set in the label font at `size` mm. */
export type MeasureText = (text: string, size: number, bold: boolean) => number;
export type LabelLogo = { href: string; aspectRatio: number };
export type LabelFormat = 'full' | 'priceCondition';
export type TextBox = { text: string; x: number; baseline: number; size: number; width: number };
export type StickerLayout = {
  entry: LabelEntry;
  url: string;
  x: number;
  qr: { x: number; y: number; box: number; module: number; size: number; dark: boolean[] } | null;
  textArea: { x: number; y: number; width: number; height: number };
  name: TextBox;
  price: TextBox;
  condition: TextBox;
  logo?: { href: string; x: number; y: number; width: number; height: number };
};
export type StripLayout = { index: number; stickers: [StickerLayout] | [StickerLayout, StickerLayout] };

export const labelFont = 'Arial, Helvetica, sans-serif';

function qrMatrix(url: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const dark: boolean[] = [];
  for (let row = 0; row < modules.size; row++) for (let col = 0; col < modules.size; col++) dark.push(!!modules.get(row, col));
  return { size: modules.size, dark };
}
function fit(text: string, max: number, width: number, bold: boolean, measure: MeasureText) {
  const natural = measure(text, max, bold);
  const size = natural > width ? max * (width / natural) : max;
  return { size, width: measure(text, size, bold) };
}

function sticker(entry: LabelEntry, url: string, x: number, side: 'left' | 'right', measure: MeasureText, logo: LabelLogo | null, format: LabelFormat): StickerLayout {
  const left = x + (side === 'left' ? labelPaper.edgeMargin : labelPaper.splitMargin);
  const right = x + labelPaper.stickerWidth - (side === 'left' ? labelPaper.splitMargin : labelPaper.edgeMargin);
  const nameWidth = right - left;
  const fullName = entry.name.trim().replace(/\s+/g, ' ');
  const nameSize = Math.max(1.9, fit(fullName, 2.4, nameWidth, true, measure).size);
  let nameText = fullName;
  if (measure(nameText, nameSize, true) > nameWidth) {
    const characters = [...fullName];
    while (characters.length && measure(characters.join('').trimEnd() + '…', nameSize, true) > nameWidth) characters.pop();
    nameText = characters.join('').trimEnd() + '…';
  }
  const name: TextBox = { text: nameText, x: left, baseline: labelPaper.verticalMargin + 2.4 * 0.8, size: nameSize, width: measure(nameText, nameSize, true) };
  const top = labelPaper.verticalMargin + 2.9, height = labelPaper.stripHeight - labelPaper.verticalMargin - top;
  if (format === 'priceCondition') {
    const textArea = { x: left, y: top, width: right - left, height };
    const priceText = formatLabelPrice(entry.priceCents);
    const price = fit(priceText, 6, textArea.width, true, measure);
    const condition = fit(entry.condition, Math.min(4.5, price.size), textArea.width, false, measure);
    const gap = 1.4, y = top + (height - price.size - gap - condition.size) / 2;
    return { name, entry, url: '', x, qr: null, textArea,
      price: { text: priceText, x: left + (textArea.width - price.width) / 2, baseline: y + price.size * 0.8, ...price },
      condition: { text: entry.condition, x: left + (textArea.width - condition.width) / 2, baseline: y + price.size + gap + condition.size * 0.8, ...condition },
    };
  }
  const matrix = qrMatrix(url);
  const total = matrix.size + 2 * labelPaper.quietModules;
  // Give the detailed logo the upper right area; share a footer for price and condition.
  // Keep the QR on whole printer dots, including its four-module quiet zone.
  if (logo && logo.aspectRatio > 0) {
    const footerHeight = 3.2, gap = 0.6;
    const upperHeight = height - footerHeight - gap;
    const module = Math.floor(upperHeight / total / dot) * dot;
    const box = module * total;
    const logoX = left + box + labelPaper.textGap;
    const logoWidth = Math.min(right - logoX, upperHeight * logo.aspectRatio);
    const logoHeight = logoWidth / logo.aspectRatio;
    const textArea = { x: left, y: top + upperHeight + gap, width: right - left, height: footerHeight };
    const desiredCondition = fit(entry.condition, 3.2, textArea.width * 0.45, false, measure);
    const priceText = formatLabelPrice(entry.priceCents);
    const price = fit(priceText, footerHeight, textArea.width - desiredCondition.width - gap, true, measure);
    const condition = fit(entry.condition, Math.min(3.2, price.size), textArea.width * 0.45, false, measure);
    if (module >= 3 * dot && logoHeight >= 7 && price.size >= 2.6 && condition.size >= 1.8) {
      const baseline = textArea.y + footerHeight * 0.8;
      return { name, entry, url, x, textArea,
        qr: { x: left, y: top + (upperHeight - box) / 2, box, module, size: matrix.size, dark: matrix.dark },
        price: { text: priceText, x: left, baseline, ...price },
        condition: { text: entry.condition, x: right - condition.width, baseline, ...condition },
        logo: { href: logo.href, x: logoX + (right - logoX - logoWidth) / 2, y: top + (upperHeight - logoHeight) / 2, width: logoWidth, height: logoHeight },
      };
    }
  }
  // Whole printer dots per module keep every module the same size on paper.
  const module = Math.floor(height / total / dot) * dot;
  if (module < 2 * dot) throw new Error('LABEL_QR_TOO_DENSE');
  const box = module * total;
  const qr = { x: left, y: top + (height - box) / 2, box, module, size: matrix.size, dark: matrix.dark };
  const textArea = { x: left + box + labelPaper.textGap, y: top, width: right - (left + box + labelPaper.textGap), height };
  const priceText = formatLabelPrice(entry.priceCents);
  const conditionText = entry.condition;

  const stack = (max: { price: number; condition: number }, logoHeight: number) => {
    const price = fit(priceText, max.price, textArea.width, true, measure);
    const condition = fit(conditionText, Math.min(max.condition, price.size), textArea.width, false, measure);
    const textHeight = price.size + limits.lineGap + condition.size;
    const block = textHeight + (logoHeight ? limits.lineGap + logoHeight : 0);
    const y = textArea.y + (textArea.height - block) / 2;
    // Baselines at 0.8 em leave room for descenders of the line above.
    const priceBox = { text: priceText, x: textArea.x, baseline: y + price.size * 0.8, size: price.size, width: price.width };
    const conditionBox = { text: conditionText, x: textArea.x, baseline: y + price.size + limits.lineGap + condition.size * 0.8, size: condition.size, width: condition.width };
    return { price: priceBox, condition: conditionBox, textHeight, logoTop: y + textHeight + limits.lineGap };
  };

  const plain = stack(limits.noLogo, 0);
  if (logo && logo.aspectRatio > 0) {
    const text = stack(limits.withLogo, 0);
    const room = textArea.height - text.textHeight - limits.lineGap;
    const width = Math.min(textArea.width, room * logo.aspectRatio), logoHeight = width / logo.aspectRatio;
    // The logo may only shrink text that stays readable; width-bound text is the same size either way.
    const readable = (withLogo: number, without: number, minimum: number) => withLogo >= Math.min(without, minimum) - 1e-9;
    if (logoHeight >= limits.minLogoHeight && readable(text.price.size, plain.price.size, limits.minPrice) && readable(text.condition.size, plain.condition.size, limits.minCondition)) {
      const placed = stack(limits.withLogo, logoHeight);
      return { name, entry, url, x, qr, textArea, price: placed.price, condition: placed.condition,
        logo: { href: logo.href, x: textArea.x, y: placed.logoTop, width, height: logoHeight } };
    }
  }
  return { name, entry, url, x, qr, textArea, price: plain.price, condition: plain.condition };
}

/** Left half for the first copy of each pair, right half for the next; an odd last strip keeps its right half blank. */
export function layoutStrips(entries: readonly LabelEntry[], siteOrigin: string, measure: MeasureText, logo: LabelLogo | null = null, format: LabelFormat = 'full'): StripLayout[] {
  const strips: StripLayout[] = [];
  for (let index = 0; index < entries.length; index += 2) {
    const [first, second] = [entries[index], entries[index + 1]];
    const leftSticker = sticker(first, publicCardUrl(siteOrigin, first.publicId), 0, 'left', measure, logo, format);
    strips.push({
      index: strips.length,
      stickers: second
        ? [leftSticker, sticker(second, publicCardUrl(siteOrigin, second.publicId), labelPaper.stickerWidth, 'right', measure, logo, format)]
        : [leftSticker],
    });
  }
  return strips;
}

/** Conservative estimate used outside a browser; the print view measures with the real font. */
export const estimateText: MeasureText = (text, size, bold) => [...text].length * size * (bold ? 0.62 : 0.56);
