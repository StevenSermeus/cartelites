import QRCode from 'qrcode';
import { formatLabelPrice, publicCardUrl, type LabelEntry } from './cardLabels';

/**
 * Brother QL-600B / QL-800, DK-22205 continuous 62 mm white roll: one 62 × 20 mm page per strip,
 * two 31 × 20 mm stickers per strip. All values are millimetres at 100 % scale.
 */
export const labelPaper = {
  stripWidth: 62,
  stripHeight: 20,
  stickerWidth: 31,
  dpi: 300,
  // Printable area of the 62 mm roll is about 58.9 mm; keep the outer edges clear.
  edgeMargin: 1.5,
  // Margin on each side of the 31 mm hand-cut line.
  splitMargin: 1,
  verticalMargin: 1.5,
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
export type TextBox = { text: string; x: number; baseline: number; size: number; width: number };
export type StickerLayout = {
  entry: LabelEntry;
  url: string;
  x: number;
  qr: { x: number; y: number; box: number; module: number; size: number; dark: boolean[] };
  textArea: { x: number; y: number; width: number; height: number };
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

function sticker(entry: LabelEntry, url: string, x: number, side: 'left' | 'right', measure: MeasureText, logo: LabelLogo | null): StickerLayout {
  const left = x + (side === 'left' ? labelPaper.edgeMargin : labelPaper.splitMargin);
  const right = x + labelPaper.stickerWidth - (side === 'left' ? labelPaper.splitMargin : labelPaper.edgeMargin);
  const top = labelPaper.verticalMargin, height = labelPaper.stripHeight - 2 * labelPaper.verticalMargin;
  const matrix = qrMatrix(url);
  const total = matrix.size + 2 * labelPaper.quietModules;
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
      return { entry, url, x, qr, textArea, price: placed.price, condition: placed.condition,
        logo: { href: logo.href, x: textArea.x, y: placed.logoTop, width, height: logoHeight } };
    }
  }
  return { entry, url, x, qr, textArea, price: plain.price, condition: plain.condition };
}

/** Left half for the first copy of each pair, right half for the next; an odd last strip keeps its right half blank. */
export function layoutStrips(entries: readonly LabelEntry[], siteOrigin: string, measure: MeasureText, logo: LabelLogo | null = null): StripLayout[] {
  const strips: StripLayout[] = [];
  for (let index = 0; index < entries.length; index += 2) {
    const [first, second] = [entries[index], entries[index + 1]];
    const leftSticker = sticker(first, publicCardUrl(siteOrigin, first.publicId), 0, 'left', measure, logo);
    strips.push({
      index: strips.length,
      stickers: second
        ? [leftSticker, sticker(second, publicCardUrl(siteOrigin, second.publicId), labelPaper.stickerWidth, 'right', measure, logo)]
        : [leftSticker],
    });
  }
  return strips;
}

/** Conservative estimate used outside a browser; the print view measures with the real font. */
export const estimateText: MeasureText = (text, size, bold) => [...text].length * size * (bold ? 0.62 : 0.56);
