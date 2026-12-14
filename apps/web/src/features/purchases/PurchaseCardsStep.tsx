import { expandPurchaseQuantity } from '../../../../../packages/domain/src/purchaseQuantity';
import './purchase-card-search.css';
import { ItemThumbnail } from '../../components/workspace/ItemThumbnail';
import {
  catalogImage,
  catalogSelection,
  catalogImageLabel,
  catalogMessage,
  catalogLanguageName,
  type CatalogGame,
} from '../../../../../packages/domain/src/localCatalog';
import type { CatalogueReference } from '../../../../../packages/domain/src/cardCatalogue';
import { catalog } from '../../catalogClient';
import { PurchaseValuation } from './PurchaseValuation';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PurchaseEntry } from '../../../../../packages/domain/src/purchaseEntry';
import { usePurchaseDraft } from './PurchaseDraftProvider';
import { PurchaseLineEditor } from './PurchaseLineEditor';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { LoadState } from '../../components/workspace/LoadState';
type Result = {
  id: string;
  name: string;
  number: string;
  series: string;
  image?: string;
  setId?: string;
  reference?: CatalogueReference;
  imageLabel?: string;
  language?: string;
};
export function PurchaseCardsStep() {
  const { draft, update } = usePurchaseDraft(),
    [query, setQuery] = useState(''),
    [game, setGame] = useState<PurchaseEntry['tcg']>('pokemon'),
    [language, setLanguage] = useState('fr'),
    [page, setPage] = useState(1);
  const [games, setGames] = useState<CatalogGame[]>([]);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  useEffect(() => {
    let active = true;
    void catalog
      .games()
      .then((data) => {
        if (active) setGames(data.items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const [result, setResult] = useState<{
    key: string;
    rows: Result[];
    hasMore: boolean;
    message: string;
  }>({ key: '', rows: [], hasMore: false, message: '' });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  const key = JSON.stringify([query, game, language, page]),
    root = useRef<HTMLDivElement>(null),
    [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (!query.trim() || game === 'other') {
      setBusy(false);
      return;
    }
    let active = true;
    setBusy(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const data = await catalog.search({
          gameId: game,
          query,
          language,
          cursor: cursors[page - 1],
          size: 24,
        });
        if (active) {
          setResult({
            key,
            rows: data.items.map((card) => ({
              id: card.id,
              name: card.name,
              number: card.number ?? '',
              series: card.setName ?? '',
              setId: card.setId,
              image: catalogImage(card),
              imageLabel: catalogImageLabel(card),
              ...catalogSelection(card, data.version),
            })),
            hasMore: !!data.nextCursor,
            message: catalogMessage(data.status),
          });
          setCursors((previous) => [
            ...previous.slice(0, page),
            ...(data.nextCursor ? [data.nextCursor] : []),
          ]);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Recherche indisponible.');
      } finally {
        if (active) setBusy(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, query, game, language, page, retry]);
  function add(card?: Result) {
    const row: PurchaseEntry = {
      key: crypto.randomUUID(),
      name: card?.name ?? query,
      tcg: game,
      series: card?.series ?? '',
      identifier: card?.number ?? '',
      marketValue: '',
      discountPercent: '70',
      askingPrice: '',
      language: (card?.language ?? language) as PurchaseEntry['language'],
      condition: 'NM',
      catalogueReference: card?.reference,
      catalogueImageUrl: card?.image,
    };
    update({ rows: [...draft.rows, row] });
    setEditing(row.key);
    requestAnimationFrame(() => {
      const input = root.current?.querySelector<HTMLInputElement>(
        `[data-line="${row.key}"] input[inputmode=decimal]`,
      );
      input?.focus({ preventScroll: true });
    });
  }
  const edit = (row: PurchaseEntry) => (
    <div data-line={row.key} key={row.key}>
      <PurchaseLineEditor
        row={row}
        rowCount={draft.rows.length}
        onQuantity={(quantity) =>
          update({
            rows: expandPurchaseQuantity(draft.rows, row.key, quantity, () => crypto.randomUUID()),
          })
        }
        onChange={(next) =>
          update({ rows: draft.rows.map((value) => (value.key === row.key ? next : value)) })
        }
        onRemove={() => update({ rows: draft.rows.filter((value) => value.key !== row.key) })}
      />
    </div>
  );
  const rows = result.key === key ? result.rows : [];
  return (
    <div ref={root} className="purchase-card-search">
      <div className="sticky-search purchase-search-panel">
        <Input
          type="search"
          aria-label="Rechercher une carte"
          placeholder="Nom, série, numéro de carte…"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
            setCursors([undefined]);
          }}
        />
        <div className="filter-bar">
          <label>
            Jeu
            <select
              value={game}
              onChange={(event) => {
                setGame(event.target.value as PurchaseEntry['tcg']);
                setPage(1);
                setCursors([undefined]);
              }}
            >
              <option value="pokemon">Pokémon</option>
              <option value="riftbound">Riftbound</option>
              <option value="other">Autre / manuel</option>
            </select>
          </label>
          <label>
            Langue
            <select
              value={language}
              onChange={(event) => {
                setLanguage(event.target.value);
                setPage(1);
                setCursors([undefined]);
              }}
            >
              {Array.from(
                new Set([language, ...(games.find((item) => item.id === game)?.languages ?? [])]),
              ).map((value) => (
                <option key={value} value={value}>
                  {catalogLanguageName(value)}
                </option>
              ))}
            </select>
          </label>
          <Button variant="outline" onClick={() => add()}>
            Ajouter manuellement
          </Button>
        </div>
      </div>
      <LoadState loading={busy} error={error} retry={() => setRetry((value) => value + 1)} />
      {result.key === key && result.message && <p role="status">{result.message}</p>}
      <div className="record-list">
        {rows.map((card) => {
          const added = draft.rows.find(
            (row) => row.key === editing && row.catalogueReference?.cardId === card.id,
          );
          return (
            <div key={card.id}>
              <div className="record-row purchase-card-result">
                <ItemThumbnail name={card.name} catalogueImageUrl={card.image} apiBase="" />
                <span className="purchase-card-result-copy">
                  <strong>{card.name}</strong>
                  <small>
                    {card.series} · {card.number}
                  </small>
                  {card.imageLabel && <small>{card.imageLabel}</small>}
                </span>
                <Button
                  className="purchase-card-result-add"
                  aria-label={`Ajouter ${card.name} ${card.number}`}
                  onClick={() => add(card)}
                >
                  Ajouter
                </Button>
              </div>
              {added && edit(added)}
            </div>
          );
        })}
      </div>
      {result.key === key && (rows.length > 0 || result.hasMore || page > 1) && (
        <div className="actions">
          <Button
            variant="outline"
            disabled={page === 1 || busy}
            onClick={() => setPage((value) => value - 1)}
          >
            Précédent
          </Button>
          <Button
            variant="outline"
            disabled={!result.hasMore || busy}
            onClick={() => setPage((value) => value + 1)}
          >
            Suivant
          </Button>
        </div>
      )}
      <PurchaseValuation rows={draft.rows} onChange={(rows) => update({ rows })} />
      <h2 className="page-section">Cartes du rachat ({draft.rows.length})</h2>
      {draft.rows
        .filter(
          (row) =>
            !(
              row.key === editing && rows.some((card) => card.id === row.catalogueReference?.cardId)
            ),
        )
        .map(edit)}
      {!draft.rows.length && <p>Recherchez une carte ou ajoutez-la manuellement pour commencer.</p>}
      <div className="step-actions">
        <Button asChild variant="outline">
          <Link to="/admin/purchases/new/contact">Contact</Link>
        </Button>
        {draft.rows.length > 0 ? (
          <Button asChild>
            <Link to="/admin/purchases/new/review">Vérifier le rachat</Link>
          </Button>
        ) : (
          <Button disabled>Vérifier le rachat</Button>
        )}
      </div>
    </div>
  );
}
