// Generated from packages/domain/src/cardLabels.ts. Do not edit.
// Public identifiers, label snapshots and reprint status of individual stock copies.
// Shared by Convex, the API public page and the web labels so that every surface
// applies exactly the same rules.

export const publicIdAlphabet = '23456789abcdefghjkmnpqrstuvwxyz';
export const publicIdLength = 8;
const publicIdPattern = new RegExp(`^[${publicIdAlphabet}]{${publicIdLength}}$`);

export const isPublicId = (value: string) => publicIdPattern.test(value);

/** Unbiased random identifier; `random` must return cryptographically random bytes. */
export function newPublicId(random: (length: number) => Uint8Array = (length) => crypto.getRandomValues(new Uint8Array(length))) {
  const limit = 256 - (256 % publicIdAlphabet.length);
  let id = '';
  while (id.length < publicIdLength) {
    for (const byte of random(publicIdLength * 2)) {
      if (byte < limit && id.length < publicIdLength) id += publicIdAlphabet[byte % publicIdAlphabet.length];
    }
  }
  return id;
}

export const publicCardPath = (publicId: string) => `/c/${publicId}`;
export const publicCardUrl = (siteOrigin: string, publicId: string) => `${siteOrigin.replace(/\/+$/, '')}${publicCardPath(publicId)}`;

/** Reads the identifier from a scanned share URL, a bare identifier or a URL typed by a keyboard-emulating scanner. */
export function publicIdFromScan(text: string): string | null {
  const value = text.trim();
  const candidate = (value.match(/\/c\/([0-9a-z]+)(?:[/?#]|$)/i) ?? value.match(/^([0-9a-z]+)$/i))?.[1]?.toLowerCase();
  return candidate && isPublicId(candidate) ? candidate : null;
}

export type LabelSource = {
  status: string;
  origin?: string;
  productType?: string;
  condition?: string;
  gradingCompany?: string;
  gradingGrade?: string;
  askingPriceCents?: number;
  labelPrintedAt?: number;
  labelPriceCents?: number | null;
  labelCondition?: string;
};

/** État printed on the sticker and shown on the public card page. */
export function labelCondition(item: Pick<LabelSource, 'productType' | 'condition' | 'gradingCompany' | 'gradingGrade'>) {
  if (item.gradingCompany) return [item.gradingCompany, item.gradingGrade].filter(Boolean).join(' ').trim();
  if (item.productType === 'sealed') return 'Scellé';
  if (item.productType === 'other') return 'Article';
  return item.condition ?? 'NM';
}
export const labelPrice = (item: Pick<LabelSource, 'askingPriceCents'>) => item.askingPriceCents ?? null;

/** Quantity products from suppliers are not individual copies and have no copy label. */
export const tracksLabel = (item: Pick<LabelSource, 'origin'>) => item.origin !== 'supplier';

export type LabelStatus = 'sold' | 'toPrint' | 'toReprint' | 'upToDate';
export const labelStatuses = ['toPrint', 'toReprint', 'upToDate', 'sold'] as const satisfies readonly LabelStatus[];
export const labelStatusText: Record<LabelStatus, string> = {
  sold: 'Vendue',
  toPrint: 'À imprimer',
  toReprint: 'À réimprimer',
  upToDate: 'À jour',
};

/** Rules apply in this order: sold, never printed, printed values differ, up to date. */
export function labelStatus(item: LabelSource): LabelStatus {
  if (item.status === 'sold') return 'sold';
  if (item.labelPrintedAt === undefined) return 'toPrint';
  return (item.labelPriceCents ?? null) !== labelPrice(item) || item.labelCondition !== labelCondition(item) ? 'toReprint' : 'upToDate';
}

export function formatLabelPrice(cents: number | null, currency = 'EUR', locale = 'fr-BE') {
  if (cents === null) return 'Sur demande';
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(cents / 100);
}

export type LabelEntry = {
  itemId: string;
  publicId: string;
  name: string;
  identifier?: string;
  priceCents: number | null;
  condition: string;
};
