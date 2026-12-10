import './manual-catalog-link.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createLocalCatalog,
  catalogImage,
  catalogImageLabel,
  catalogVariantBadges,
  catalogLanguageName,
  catalogMessage,
  manualCatalogLanguages,
  type CatalogPage,
  type CatalogRecord,
} from '../../../../../packages/domain/src/localCatalog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { ItemThumbnail } from '../../components/workspace/ItemThumbnail';
import {
  mappingLanguages,
  searchManualCatalogPage,
  manualCatalogLinkError,
  manualCatalogLinkPayload,
  manualCatalogUnlinkPayload,
  type ManualCatalogItem,
} from './manualCatalogLinkPayload';

type Selection = { card: CatalogRecord; version: string };
export function ManualCatalogLink({
  item,
  request,
  onChanged,
  onClose,
}: {
  item: ManualCatalogItem;
  request: <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
  onChanged: (message?: string) => void;
  onClose: () => void;
}) {
  const catalog = useMemo(() => createLocalCatalog(request), [request]);
  const [gameId, setGameId] = useState(item.tcg ?? '');
  const languages = mappingLanguages(item.language, manualCatalogLanguages);
  const [language, setLanguage] = useState(
    item.language && item.language !== 'zh' ? item.language : '',
  );
  const [query, setQuery] = useState(item.identifier || item.name);
  const [cursor, setCursor] = useState<string>();
  const [retry, setRetry] = useState(0);
  const [search, setSearch] = useState<{
    key: string;
    page?: CatalogPage;
    error?: string;
    busy: boolean;
  }>({ key: '', busy: false });
  const [selection, setSelection] = useState<Selection>();
  const [variants, setVariants] = useState<{
    key: string;
    items: CatalogRecord[];
    cursor?: string;
    busy: boolean;
    error?: string;
  }>({ key: '', items: [], busy: false });
  const [variantCursor, setVariantCursor] = useState<string>();
  const [variantRetry, setVariantRetry] = useState(0);
  const [printingChoice, setPrintingChoice] = useState<string>();
  const [unlinking, setUnlinking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reloadRequired, setReloadRequired] = useState(false);
  const lock = useRef(false),
    alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const searchKey = JSON.stringify([gameId, language, query, cursor]);
  useEffect(() => {
    if (!gameId || !language || !query.trim()) {
      setSearch({ key: searchKey, busy: false });
      return;
    }
    let active = true;
    setSearch({ key: searchKey, busy: true });
    const timer = window.setTimeout(() => {
      void searchManualCatalogPage(
        (nextCursor) => catalog.search({ gameId, language, query, cursor: nextCursor, size: 12 }),
        cursor,
        () => active,
      )
        .then((page) => {
          if (active) setSearch({ key: searchKey, page, busy: false });
        })
        .catch(() => {
          if (active)
            setSearch({ key: searchKey, error: 'Recherche indisponible. Réessayez.', busy: false });
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [catalog, gameId, language, query, cursor, searchKey, retry]);
  const variantKey = selection ? `${selection.card.id}:${selection.version}` : '';
  useEffect(() => {
    if (!selection) return;
    let active = true;
    setVariants((previous) => ({
      key: variantKey,
      items: previous.key === variantKey ? previous.items : [],
      busy: true,
    }));
    void catalog
      .detail({
        gameId,
        language: selection.card.language,
        kind: 'card',
        id: selection.card.id,
        cursor: variantCursor,
        size: 24,
      })
      .then((page) => {
        if (!active) return;
        if (
          page.status !== 'ok' ||
          !page.item ||
          page.item.id !== selection.card.id ||
          page.version !== selection.version
        )
          throw new Error(
            'La fiche du catalogue a changé ou est indisponible. Recherchez à nouveau la carte.',
          );
        setVariants((previous) => ({
          key: variantKey,
          items: variantCursor
            ? [
                ...previous.items,
                ...page.items.filter((row) => !previous.items.some((old) => old.id === row.id)),
              ]
            : page.items,
          cursor: page.nextCursor ?? undefined,
          busy: false,
        }));
      })
      .catch((reason) => {
        if (active)
          setVariants((previous) => ({
            ...previous,
            key: variantKey,
            busy: false,
            error: reason instanceof Error ? reason.message : 'Variantes indisponibles.',
          }));
      });
    return () => {
      active = false;
    };
  }, [catalog, gameId, selection, variantKey, variantCursor, variantRetry]);
  function resetChoice() {
    setSelection(undefined);
    setVariantCursor(undefined);
    setPrintingChoice(undefined);
    setUnlinking(false);
    setError('');
  }
  function selectCard(card: CatalogRecord, version?: string) {
    if (!version) return;
    setSelection({ card, version });
    setVariantCursor(undefined);
    setPrintingChoice(undefined);
    setUnlinking(false);
    setError('');
  }
  const activeSearch: typeof search =
    search.key === searchKey ? search : { key: searchKey, busy: true };
  const activeVariants: typeof variants =
    variants.key === variantKey ? variants : { key: variantKey, items: [], busy: true };
  const printing = activeVariants.items.find((row) => row.id === printingChoice);
  const attributions = [
    ...new Set(
      [...(activeSearch.page?.items ?? []), selection?.card, printing]
        .map((record) => record?.attribution)
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const canSave =
    !reloadRequired &&
    !busy &&
    (unlinking ||
      Boolean(
        selection &&
          !activeVariants.busy &&
          !activeVariants.error &&
          printingChoice !== undefined &&
          (printingChoice === '' || printing),
      ));
  async function save() {
    if (lock.current || !canSave) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const payload = unlinking
        ? manualCatalogUnlinkPayload(item)
        : manualCatalogLinkPayload(item, selection!.card, selection!.version, printing);
      await request('/stock/catalog-link', { method: 'POST', body: JSON.stringify(payload) });
      if (alive.current) {
        onChanged('Association au catalogue mise à jour.');
        onClose();
      }
    } catch (reason) {
      if (alive.current) {
        setError(manualCatalogLinkError(reason));
        setReloadRequired(true);
      }
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl" showCloseButton={!busy}>
        <DialogTitle>Associer au catalogue</DialogTitle>
        <DialogDescription>
          Choisissez vous-même la carte et sa variante pour « {item.name} ». Le nom saisi, les
          quantités, les coûts et les documents restent conservés.
        </DialogDescription>
        {item.productRevision !== undefined && (
          <p>Cette association concerne le produit et tous ses lots de stock.</p>
        )}
        {(item.catalogueReference || item.catalogueCardId) && (
          <p>
            Association actuelle :{' '}
            {item.catalogueReference?.provider === 'catalog' ? 'catalogue' : 'ancienne référence'}
            {item.catalogueReference?.printedLanguage
              ? ` · ${catalogLanguageName(item.catalogueReference.printedLanguage)}`
              : ''}
          </p>
        )}
        <fieldset disabled={busy || reloadRequired} className="grid gap-3">
          <label>
            Jeu
            <select
              className="block w-full rounded border p-2"
              value={gameId}
              disabled={Boolean(item.tcg)}
              onChange={(event) => {
                setGameId(event.target.value);
                setCursor(undefined);
                resetChoice();
              }}
            >
              <option value="">Choisir le jeu</option>
              <option value="pokemon">Pokémon</option>
              <option value="riftbound">Riftbound</option>
            </select>
          </label>
          <label>
            Langue de la carte
            <select
              className="block w-full rounded border p-2"
              value={language}
              disabled={Boolean(item.language && item.language !== 'zh')}
              onChange={(event) => {
                setLanguage(event.target.value);
                setCursor(undefined);
                resetChoice();
              }}
            >
              <option value="">Choisir la langue</option>
              {languages.map((value) => (
                <option value={value} key={value}>
                  {catalogLanguageName(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nom ou numéro de carte
            <Input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setCursor(undefined);
                resetChoice();
              }}
              placeholder="Nom, extension, numéro…"
            />
          </label>
          {activeSearch.busy && <p role="status">Recherche des cartes…</p>}
          {activeSearch.error && (
            <div role="alert">
              {activeSearch.error}{' '}
              <Button variant="outline" onClick={() => setRetry((value) => value + 1)}>
                Réessayer
              </Button>
            </div>
          )}
          {activeSearch.page && (
            <>
              {activeSearch.page.status !== 'ok' && !activeSearch.page.nextCursor && (
                <p role="status">{catalogMessage(activeSearch.page.status)}</p>
              )}
              {activeSearch.page.suggestions?.length ? (
                <p>Précisez le nom du Pokémon ou recherchez avec le numéro et l’extension.</p>
              ) : null}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {activeSearch.page.items.map((card) => (
                  <button
                    type="button"
                    className={`manual-catalog-result rounded border p-3 text-left ${selection?.card.id === card.id ? 'ring-2 ring-primary' : ''}`}
                    aria-pressed={selection?.card.id === card.id}
                    key={card.id}
                    onClick={() => selectCard(card, activeSearch.page?.version)}
                  >
                    <ItemThumbnail
                      apiBase=""
                      name={card.name}
                      catalogueImageUrl={catalogImage(card)}
                    />
                    <strong className="block">{card.name}</strong>
                    <span>
                      {card.setName} · {card.number} · {catalogLanguageName(card.language)}
                    </span>
                    {catalogImageLabel({ ...card, attribution: undefined }) && (
                      <small className="block">
                        {catalogImageLabel({ ...card, attribution: undefined })}
                      </small>
                    )}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                {cursor && (
                  <Button variant="outline" onClick={() => setCursor(undefined)}>
                    Premiers résultats
                  </Button>
                )}
                {activeSearch.page.nextCursor && (
                  <Button
                    variant="outline"
                    onClick={() => setCursor(activeSearch.page?.nextCursor ?? undefined)}
                  >
                    {activeSearch.page.items.length
                      ? 'Résultats suivants'
                      : 'Continuer la recherche'}
                  </Button>
                )}
              </div>
            </>
          )}
          {selection && !unlinking && (
            <section
              className="grid gap-3 rounded border p-3"
              aria-label="Confirmer la carte et sa variante"
            >
              <h3 className="font-semibold">Carte choisie : {selection.card.name}</h3>
              <p>
                {selection.card.setName} · {selection.card.number} ·{' '}
                {catalogLanguageName(selection.card.language)}
              </p>
              {activeVariants.busy && <p role="status">Chargement des variantes…</p>}
              {activeVariants.error && (
                <div role="alert">
                  {activeVariants.error}{' '}
                  <Button variant="outline" onClick={() => setVariantRetry((value) => value + 1)}>
                    Réessayer
                  </Button>
                </div>
              )}
              <label>
                Variante
                <select
                  className="block w-full rounded border p-2"
                  value={printingChoice ?? '__choose__'}
                  onChange={(event) =>
                    setPrintingChoice(
                      event.target.value === '__choose__' ? undefined : event.target.value,
                    )
                  }
                >
                  <option value="__choose__">
                    Choisir une variante ou la laisser non précisée
                  </option>
                  <option value="">Variante non précisée</option>
                  {activeVariants.items.map((row) => (
                    <option key={row.id} value={row.id}>
                      {catalogVariantBadges(row)
                        .map(({ label }) => label)
                        .join(' · ') || row.name}
                    </option>
                  ))}
                </select>
              </label>
              {activeVariants.cursor && (
                <Button
                  variant="outline"
                  disabled={activeVariants.busy}
                  onClick={() => setVariantCursor(activeVariants.cursor)}
                >
                  Autres variantes
                </Button>
              )}
              {printing && (
                <div className="manual-catalog-preview">
                  <ItemThumbnail
                    apiBase=""
                    name={printing.name}
                    catalogueImageUrl={catalogImage(printing)}
                  />
                  <p>{catalogImageLabel({ ...printing, attribution: undefined })}</p>
                </div>
              )}
            </section>
          )}
          {(item.catalogueReference || item.catalogueCardId) && !unlinking && (
            <Button
              variant="outline"
              onClick={() => {
                setUnlinking(true);
                setError('');
              }}
            >
              Retirer l’association
            </Button>
          )}
          {unlinking && (
            <p role="status">Confirmer le retrait de l’association au catalogue de cet article ?</p>
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {reloadRequired && (
          <Button
            variant="outline"
            onClick={() => {
              onChanged();
              onClose();
            }}
          >
            Actualiser l’article avant de réessayer
          </Button>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Annuler
          </Button>
          <Button disabled={!canSave} onClick={() => void save()}>
            {busy
              ? 'Enregistrement…'
              : unlinking
                ? 'Confirmer le retrait'
                : 'Confirmer l’association'}
          </Button>
        </div>
        {attributions.length > 0 && (
          <footer className="manual-catalog-attribution">
            {attributions.map((credit) => (
              <p key={credit}>{credit}</p>
            ))}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
