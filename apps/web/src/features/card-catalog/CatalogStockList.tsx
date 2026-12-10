import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { catalog } from '../../catalogClient';
import type { CatalogStockPage } from '../../../../../packages/domain/src/localCatalog';
import { formatMoney } from '../../shopFormat';
import { Button } from '../../components/ui/button';
import { ItemThumbnail } from '../../components/workspace/ItemThumbnail';
import { LoadState } from '../../components/workspace/LoadState';
export function CatalogStockList({ cardId, printingId }: { cardId: string; printingId?: string }) {
  const [cursor, setCursor] = useState<string>(),
    [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ page?: CatalogStockPage; busy: boolean; error?: string }>({
    busy: true,
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry explicitly refreshes the stock request.
  useEffect(() => {
    let active = true;
    setState({ busy: true });
    void catalog
      .stock({ cardId, printingId, cursor, size: 12 })
      .then((page) => {
        if (active) setState({ page, busy: false });
      })
      .catch(() => {
        if (active) setState({ busy: false, error: 'Stock indisponible. Réessayez.' });
      });
    return () => {
      active = false;
    };
  }, [cardId, printingId, cursor, retry]);
  return (
    <section className="catalog-stock-panel">
      <h2>En boutique{printingId ? ' · impression sélectionnée' : ''}</h2>
      <LoadState
        loading={state.busy}
        error={state.error}
        retry={() => setRetry((value) => value + 1)}
      />
      {state.page?.status === 'empty' && <p>Aucun exemplaire public disponible.</p>}
      <div className="card-catalog-grid">
        {state.page?.items.map((item) => (
          <article key={item.id} className="card-catalog-tile">
            <ItemThumbnail apiBase="" name={item.name} catalogueImageUrl={item.imageUrl} />
            <h3>{item.name}</h3>
            <p>
              {[item.language, item.condition, item.gradingCompany, item.gradingGrade]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p>
              {item.quantity} disponible(s) ·{' '}
              {item.priceCents === undefined ? 'Prix sur demande' : formatMoney(item.priceCents)}
            </p>
            <Link to={`/convention/${encodeURIComponent(item.id)}`}>Voir l’exemplaire</Link>
          </article>
        ))}
      </div>
      <div className="card-catalog-pagination">
        {cursor && (
          <Button variant="outline" onClick={() => setCursor(undefined)}>
            Première page
          </Button>
        )}
        {state.page?.nextCursor && (
          <Button variant="outline" onClick={() => setCursor(state.page!.nextCursor!)}>
            Stock suivant
          </Button>
        )}
      </div>
    </section>
  );
}
