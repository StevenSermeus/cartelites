import type { MarketPriceQuery } from './marketPrices';

export const marketConditions = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'] as const;
export function marketCondition(value?: string): MarketPriceQuery['condition'] {
  if (value === 'M') return 'MT';
  return marketConditions.includes(value as (typeof marketConditions)[number])
    ? (value as (typeof marketConditions)[number])
    : undefined;
}

export const refreshStateLabels = {
  queued: 'Actualisation en attente',
  running: 'Actualisation en cours',
  succeeded: 'Dernière actualisation terminée',
  partial: 'Dernière collecte partielle',
  failed: 'Dernière actualisation échouée',
  blocked_access: 'Collecte suspendue : accès Cardmarket à rétablir',
  cancelled: 'Actualisation annulée',
};

/** Preserve only product identity; job filters come from the explicit research fields. */
export function researchProductUrl(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Collez une URL de fiche produit Cardmarket valide.');
  }
  const productId = url.searchParams.get('idProduct');
  const numeric =
    /^\/[a-z]{2}\/Pokemon\/Products$/.test(url.pathname) && /^[1-9]\d*$/.test(productId ?? '');
  if (
    url.protocol !== 'https:' ||
    !['cardmarket.com', 'www.cardmarket.com'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    !(numeric || /^\/[a-z]{2}\/Pokemon\/Products\/Singles\/.+/.test(url.pathname))
  ) {
    throw new Error('Utilisez une fiche Pokémon https://www.cardmarket.com/…/Products/…');
  }
  url.hash = '';
  url.search = '';
  if (numeric && productId) url.searchParams.set('idProduct', productId);
  return url.toString();
}
