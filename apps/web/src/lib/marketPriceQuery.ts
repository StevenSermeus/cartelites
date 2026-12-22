import type {
  MarketPriceMode,
  MarketPriceQuery,
  MarketPriceSource,
} from '../../../../packages/domain/src/marketPrices';
import type { CatalogueReference } from '../../../../packages/domain/src/cardCatalogue';
import {
  marketCondition,
  researchProductUrl as cardmarketProductUrl,
} from '../../../../packages/domain/src/marketResearch';
export {
  marketCondition,
  marketConditions,
  researchProductUrl as cardmarketProductUrl,
} from '../../../../packages/domain/src/marketResearch';
export type MarketIdentity = {
  name: string;
  series?: string;
  identifier?: string;
  language?: string;
  gradingCompany?: string;
  gradingGrade?: string;
  condition?: string;
  catalogueReference?: CatalogueReference;
  productType?: 'card' | 'sealed' | 'other';
  tcg?: 'pokemon' | 'riftbound' | 'other';
};
export const marketIdentityKey = (item: MarketIdentity) =>
  JSON.stringify([
    item.name,
    item.series,
    item.identifier,
    item.language,
    item.gradingCompany,
    item.gradingGrade,
    item.condition,
    item.catalogueReference,
  ]);
export const marketQuery = (item: MarketIdentity) =>
  [item.name, item.identifier, item.gradingCompany, item.gradingGrade]
    .filter(Boolean)
    .join(' ')
    .slice(0, 200);
export function buildMarketQuery(
  item: MarketIdentity,
  source: MarketPriceSource,
  mode: MarketPriceMode,
  query: string,
  productUrl?: string,
): MarketPriceQuery {
  return {
    source,
    query: query.trim(),
    ...(source === 'cardmarket' && productUrl?.trim()
      ? { productUrl: cardmarketProductUrl(productUrl) }
      : {}),
    mode,
    page: 1,
    language: item.language,
    gradingCompany: item.gradingCompany,
    grade: item.gradingGrade,
    collectorNumber: item.identifier,
    setName: item.series,
    ...(source === 'cardmarket' ? { condition: marketCondition(item.condition) } : {}),
  };
}

export function selectMarketProduct(query: MarketPriceQuery, productUrl: string): MarketPriceQuery {
  if (query.source !== 'cardmarket')
    throw new Error('Le choix de produit concerne uniquement Cardmarket.');
  return { ...query, productUrl: cardmarketProductUrl(productUrl), page: 1, cursor: undefined };
}
