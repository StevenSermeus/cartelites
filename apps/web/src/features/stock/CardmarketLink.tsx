import { useEffect, useState } from 'react';
import {
  cardmarketMappedProduct,
  cardmarketMappingQuery,
  hasCardmarketLink,
  stockCardmarketUrl,
} from '../../../../../packages/domain/src/cardmarketLinks';
import { buttonVariants } from '../../components/ui/button';
import type { AccountRequest } from '../../lib/accountScope';
import type { Item } from '../../models';

export function CardmarketLink({ item, request }: { item: Item; request: AccountRequest }) {
  const [product, setProduct] = useState<number | null>(null);
  const ref = (item.productType ?? 'card') === 'card' ? item.catalogueReference : undefined;
  const refKey = ref ? JSON.stringify(ref) : '';
  // biome-ignore lint/correctness/useExhaustiveDependencies: refKey is the stable identity of ref.
  useEffect(() => {
    setProduct(null);
    const params = ref && cardmarketMappingQuery(ref);
    if (!ref || !params) return;
    let active = true;
    request(`/card-catalog/market-links?${params}`)
      .then((data) => {
        if (active) setProduct(cardmarketMappedProduct(ref, data)?.product ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [refKey, request]);
  if (!hasCardmarketLink(item)) return null;
  return (
    <a
      className={buttonVariants({ variant: 'outline' })}
      href={stockCardmarketUrl(item, product)}
      target="_blank"
      rel="noopener noreferrer"
    >
      {product ? 'Voir sur Cardmarket ↗' : 'Rechercher sur Cardmarket ↗'}
    </a>
  );
}
