import { pokemonPopularityBonus } from './pokemonPopularity';

/** Merchandising defaults, in cents and days. No private prices enter this score. */
export const catalogueRanking = {
  affordablePriceCents: 3_000,
  premiumPriceCents: 10_000,
  affordabilityBonus: 40,
  maxAgeBonus: 180,
};

type RankedProduct = {
  name: string;
  productType?: string;
  tcg?: string;
  variant?: string;
  publicAttributes?: Record<string, string>;
  salePriceCents?: number | null;
  stockedAt: number;
};

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-_]/g, ' ').trim();

function rarityBonus(item: RankedProduct): number {
  if (item.productType && item.productType !== 'card') return 0;
  const attributes = Object.entries(item.publicAttributes ?? {})
    .filter(([key]) => ['rarity', 'rarete'].includes(normalize(key)))
    .map(([, value]) => value);
  const values = [...attributes, item.variant ?? '', item.name].map(normalize);
  if (values.some(value => /\b(sar|sir)\b|\bspecial (art|illustration) rare\b|\billustration speciale rare\b/.test(value))) return 80;
  if (values.some(value => /\b(ar|ir)\b|\b(art|illustration) rare\b/.test(value))) return 90;
  return 0;
}

/** Fixed daily clock keeps ties stable within a day; ID breaks ties in callers. */
export function catalogueRecommendationScore(item: RankedProduct, now: number): number {
  const price = item.salePriceCents;
  const affordability = price != null && Number.isFinite(price) && price >= 0
    ? Math.max(0, Math.min(1, (catalogueRanking.premiumPriceCents - price) /
      (catalogueRanking.premiumPriceCents - catalogueRanking.affordablePriceCents)))
    : 0;
  const day = 86_400_000;
  const age = Number.isFinite(item.stockedAt)
    ? Math.max(0, Math.floor(now / day) - Math.floor(item.stockedAt / day)) : 0;
  return rarityBonus(item) + pokemonPopularityBonus(item) + affordability * catalogueRanking.affordabilityBonus + Math.min(age, catalogueRanking.maxAgeBonus);
}
