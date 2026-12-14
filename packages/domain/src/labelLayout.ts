import QRCode from 'qrcode';
import { formatLabelPrice, type LabelEntry, publicCardUrl } from './cardLabels';

/**
 * Brother QL-700 / QL-600B / QL-800, DK-22205 continuous 62 mm white roll: one 62 × 20 mm page per strip,
 * two 31 × 20 mm stickers per strip. All values are millimetres at 100 % scale.
 */
export const labelPaper = {
  stripWidth: 62,
  stripHeight: 20,
  stickerWidth: 31,
  dpi: 300,
  // Printable area of the 62 mm roll is about 58.9 mm; keep the outer edges clear.
  edgeMargin: 1.6,
  // Margin on each side of the 31 mm hand-cut line.
  splitMargin: 1,
  // QL-700 minimum feed margin: exactly 35 dots at 300 dpi, with no extra inset.
  verticalMargin: (35 * 25.4) / 300,
  quietModules: 4,
  textGap: 0.4,
} as const;
const dot = 25.4 / labelPaper.dpi;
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
  identifier: TextBox | null;
  price: TextBox;
  condition: TextBox;
  logo?: { href: string; x: number; y: number; width: number; height: number };
};
export type StripLayout = {
  index: number;
  stickers: [StickerLayout] | [StickerLayout, StickerLayout];
};

export const labelFont = 'Arial, Helvetica, sans-serif';

function qrMatrix(url: string) {
  const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const dark: boolean[] = [];
  for (let row = 0; row < modules.size; row++)
    for (let col = 0; col < modules.size; col++) dark.push(!!modules.get(row, col));
  return { size: modules.size, dark };
}
function fit(text: string, max: number, width: number, bold: boolean, measure: MeasureText) {
  const natural = measure(text, max, bold);
  const size = natural > width ? max * (width / natural) : max;
  return { size, width: measure(text, size, bold) };
}

function shortened(text: string, width: number, size: number, measure: MeasureText) {
  const characters = [...text.trim().replace(/\s+/g, ' ')];
  if (measure(characters.join(''), size, true) <= width) return characters.join('');
  while (characters.length && measure(characters.join('').trimEnd() + '…', size, true) > width)
    characters.pop();
  return characters.join('').trimEnd() + '…';
}
function sticker(
  entry: LabelEntry,
  url: string,
  x: number,
  side: 'left' | 'right',
  measure: MeasureText,
  logo: LabelLogo | null,
  format: LabelFormat,
): StickerLayout {
  const left = x + (side === 'left' ? labelPaper.edgeMargin : labelPaper.splitMargin);
  const right =
    x +
    labelPaper.stickerWidth -
    (side === 'left' ? labelPaper.splitMargin : labelPaper.edgeMargin);
  const top = labelPaper.verticalMargin;
  const height = labelPaper.stripHeight - 2 * top;
  const identifierText = entry.identifier?.trim() ?? '';
  const textBox = (text: string, x: number, y: number, size: number): TextBox => ({
    text,
    x,
    baseline: y + size * 0.8,
    size,
    width: measure(text, size, true),
  });
  if (format === 'priceCondition') {
    // The collector number has reserved space; long names never push it off the label.
    const identifierSize = 2.1;
    const number = shortened(identifierText, (right - left) * 0.45, identifierSize, measure);
    const numberWidth = measure(number, identifierSize, true);
    const nameWidth = right - left - (number ? numberWidth + 0.8 : 0);
    const name = textBox(shortened(entry.name, nameWidth, 2.1, measure), left, top, 2.1);
    const identifier = number ? textBox(number, right - numberWidth, top, identifierSize) : null;
    const textArea = { x: left, y: top + 2.9, width: right - left, height: height - 2.9 };
    const priceText = formatLabelPrice(entry.priceCents);
    const price = fit(priceText, 5, textArea.width, true, measure);
    const condition = fit(
      entry.condition,
      Math.min(3.8, price.size),
      textArea.width,
      false,
      measure,
    );
    const gap = 1.4,
      y = textArea.y + (textArea.height - price.size - gap - condition.size) / 2;
    return {
      name,
      identifier,
      entry,
      url: '',
      x,
      qr: null,
      textArea,
      price: {
        text: priceText,
        x: left + (textArea.width - price.width) / 2,
        baseline: y + price.size * 0.8,
        ...price,
      },
      condition: {
        text: entry.condition,
        x: left + (textArea.width - condition.width) / 2,
        baseline: y + price.size + gap + condition.size * 0.8,
        ...condition,
      },
    };
  }
  const matrix = qrMatrix(url);
  const total = matrix.size + 2 * labelPaper.quietModules;
  // Fill the printable height instead of rounding every module down to the same dot count.
  // Rasterisation rounds module edges (4/5-dot cells at 300 dpi), preserving all quiet modules.
  // Branding never reduces the QR: name, number, price, condition and optional logo sit beside it.
  const module = (Math.floor(height / dot) * dot) / total;
  if (module < 2 * dot) throw new Error('LABEL_QR_TOO_DENSE');
  const box = module * total;
  const qr = {
    x: left,
    y: top + (height - box) / 2,
    box,
    module,
    size: matrix.size,
    dark: matrix.dark,
  };
  const textArea = {
    x: left + box + labelPaper.textGap,
    y: top,
    width: right - (left + box + labelPaper.textGap),
    height,
  };
  // Give branding a real slot rather than whatever is left after the text.
  // The QR keeps its full size; compact text preserves a readable logo on the shorter sticker.
  const branded = !!logo && logo.aspectRatio > 0 && textArea.width / logo.aspectRatio >= 3;
  const lineStep = branded ? 2 : 2.4;
  const gap = branded ? 0.1 : 0.6;
  const name = textBox(shortened(entry.name, textArea.width, 1.9, measure), textArea.x, top, 1.9);
  let y = top + lineStep;
  const identifier = identifierText
    ? textBox(shortened(identifierText, textArea.width, 1.9, measure), textArea.x, y, 1.9)
    : null;
  if (identifier) y += lineStep;
  const priceText = formatLabelPrice(entry.priceCents);
  const priceFit = fit(priceText, branded ? 2.6 : 3.5, textArea.width, true, measure);
  const price = { text: priceText, x: textArea.x, baseline: y + priceFit.size * 0.8, ...priceFit };
  y += price.size + gap;
  const conditionFit = fit(
    entry.condition,
    Math.min(branded ? 1.8 : 2.3, price.size),
    textArea.width,
    false,
    measure,
  );
  const condition = {
    text: entry.condition,
    x: textArea.x,
    baseline: y + conditionFit.size * 0.8,
    ...conditionFit,
  };
  y += condition.size + gap;
  if (branded && price.width + 0.8 + condition.width <= textArea.width) {
    condition.x = price.x + price.width + 0.8;
    condition.baseline = price.baseline;
    y = price.baseline + price.size * 0.2 + gap;
  }
  const result: StickerLayout = { name, identifier, entry, url, x, qr, textArea, price, condition };
  if (logo && logo.aspectRatio > 0) {
    const logoHeight = Math.min(8.5, top + height - y, textArea.width / logo.aspectRatio);
    if (logoHeight >= 3)
      result.logo = {
        href: logo.href,
        x: textArea.x,
        y: top + height - logoHeight,
        width: logoHeight * logo.aspectRatio,
        height: logoHeight,
      };
  }
  // Anchor the actual visible column at the right inset, not a mostly empty text box.
  // Translate only: font sizes, QR modules, logo dimensions and truncation stay unchanged.
  const columnWidth = Math.max(name.width, identifier?.width ?? 0, price.width,
    condition.x + condition.width - textArea.x, result.logo?.width ?? 0);
  const columnX = right - columnWidth;
  const shift = columnX - textArea.x;
  for (const box of [name, identifier, price, condition, result.logo]) if (box) box.x += shift;
  textArea.x = columnX;
  textArea.width = columnWidth;
  // Keep the QR at the printable left inset; its four-module quiet zone is already in its box.
  qr.x = left;
  return result;
}

/** Two copies per strip; an odd last strip keeps its right half blank. */
export function layoutStrips(
  entries: readonly LabelEntry[],
  siteOrigin: string,
  measure: MeasureText,
  logo: LabelLogo | null = null,
  format: LabelFormat = 'full',
): StripLayout[] {
  const strips: StripLayout[] = [];
  for (let index = 0; index < entries.length; index += 2) {
    const [first, second] = [entries[index], entries[index + 1]];
    const leftSticker = sticker(
      first,
      publicCardUrl(siteOrigin, first.publicId),
      0,
      'left',
      measure,
      logo,
      format,
    );
    strips.push({
      index: strips.length,
      stickers: second ? [leftSticker, sticker(second, publicCardUrl(siteOrigin, second.publicId),
        labelPaper.stickerWidth, 'right', measure, logo, format)] : [leftSticker],
    });
  }
  return strips;
}

/** Conservative estimate used outside a browser; the print view measures with the real font. */
export const estimateText: MeasureText = (text, size, bold) =>
  [...text].length * size * (bold ? 0.62 : 0.56);
