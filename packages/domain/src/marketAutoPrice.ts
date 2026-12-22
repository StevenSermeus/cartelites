import type { MarketPriceResult } from './marketPrices';
import { marketCondition } from './marketResearch';

export type MarketAutoPriceRequest = {
  generation: number;
  condition: string;
  manualRevision: number;
  identity: string;
};

export type MarketAutoPriceCurrent = {
  generation: number;
  condition: string;
  manualRevision: number;
  graded: boolean;
  identity: string;
};

export type MarketAutoPriceIdentityInput = {
  name: string;
  identifier?: string;
  series?: string;
  language?: string;
  productType?: 'card' | 'sealed' | 'other';
  tcg?: 'pokemon' | 'riftbound' | 'other';
  catalogueReference?: unknown;
  variantFlags?: string[];
};

export function marketAutoPriceIdentity(item: MarketAutoPriceIdentityInput): string {
  return JSON.stringify([
    item.name,
    item.identifier,
    item.series,
    item.language,
    item.productType,
    item.tcg,
    item.catalogueReference,
    [...(item.variantFlags ?? [])].sort(),
  ]);
}

export function marketAutoPriceCanReplace(input: {
  value: string;
  manual: boolean;
  conditionChanged: boolean;
  identity: string;
  autoOwned: { amount: string; identity: string } | null;
}): boolean {
  return (
    !input.manual &&
    (!input.value.trim() ||
      input.conditionChanged ||
      (input.value === input.autoOwned?.amount && input.identity !== input.autoOwned.identity))
  );
}

export const scanMarketReferenceCondition = 'NM';

export function marketAutoPriceRetryDelay(retryAfterSeconds?: number): number {
  const seconds = Number.isFinite(retryAfterSeconds) && (retryAfterSeconds ?? 0) > 0
    ? retryAfterSeconds!
    : 10;
  return Math.max(5_000, seconds * 1000);
}

/** Limits result-detail research to the visible card candidate. */
export function shouldLoadScanMarketPrice(visible: boolean, hasCandidate: boolean): boolean {
  return visible && hasCandidate;
}

/** Returns the verified Cardmarket EUR reference only while its form request is still current. */
export function marketAutoPriceAmount(
  result: MarketPriceResult,
  request: MarketAutoPriceRequest,
  current: MarketAutoPriceCurrent,
): number | null {
  if (
    current.graded ||
    request.generation !== current.generation ||
    request.condition !== current.condition ||
    request.manualRevision !== current.manualRevision ||
    request.identity !== current.identity ||
    marketCondition(request.condition) !== result.condition ||
    result.source !== 'cardmarket' ||
    result.status !== 'ready' ||
    result.stale ||
    result.firstPriceVerified !== true
  )
    return null;
  const firstPrice = result.listings[0]?.price;
  if (
    !firstPrice ||
    firstPrice.currency !== 'EUR' ||
    !Number.isSafeInteger(firstPrice.amountMinor) ||
    firstPrice.amountMinor <= 0
  )
    return null;
  return firstPrice.amountMinor;
}
