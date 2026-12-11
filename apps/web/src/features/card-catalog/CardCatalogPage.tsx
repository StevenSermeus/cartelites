import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  type CatalogGame,
  type CatalogPage,
  type CatalogRecord,
  catalogCategories,
  catalogImage,
  catalogVariantBadges,
  catalogImageNotice,
  catalogLanguageName,
  catalogMessage,
  catalogSpeciesMessage,
} from '../../../../../packages/domain/src/localCatalog';
import { catalog } from '../../catalogClient';
import { Button } from '../../components/ui/button';
import { ItemThumbnail } from '../../components/workspace/ItemThumbnail';
import { LoadState } from '../../components/workspace/LoadState';
import './card-catalog.css';
import { CatalogCover } from './CatalogCover';
import { CatalogStockList } from './CatalogStockList';
import { appendCatalogPage } from './catalogPagination';

const empty: CatalogPage = { status: 'empty', items: [], nextCursor: null };
const skeletons = Array.from({ length: 8 }, (_, index) => `skeleton-${index}`);
export function CardCatalogPage() {
  const [params, setParams] = useSearchParams();
  const setsView = true; // /collections remains a compatible alias for existing links.
  const gameId = params.get('game') ?? 'pokemon',
    language = params.get('language') ?? 'fr';
  const seriesId = params.get('series') ?? '',
    setId = params.get('set') ?? '',
    cardId = params.get('card') ?? '';
  const speciesId =
    params.has('species') && /^[1-9]\d*$/.test(params.get('species') ?? '')
      ? Number(params.get('species'))
      : undefined;
  const cardLanguage = params.get('cardLanguage') ?? (language === 'all' ? 'fr' : language);
  const printingId = params.get('printing') ?? undefined;
  const category = params.get('category') ?? '';
  const query = params.get('query') ?? '',
    cursor = params.get('cursor') ?? undefined;
  const [draftQuery, setDraftQuery] = useState(query);
  useEffect(() => {
    setDraftQuery(query);
  }, [query]);
  const searching = Boolean(setId || query || speciesId || language === 'all');
  const [series, setSeries] = useState<CatalogPage>(empty);
  const [seriesCursor, setSeriesCursor] = useState<string>();
  const [seriesBusy, setSeriesBusy] = useState(false);
  const [seriesError, setSeriesError] = useState(false);
  const [games, setGames] = useState<CatalogGame[]>([]),
    [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    key: string;
    page: CatalogPage;
    item?: CatalogRecord | null;
    busy: boolean;
    error?: string;
  }>({ key: '', page: empty, busy: true });
  const key = `${setsView}:${params.toString()}`;
  const sentinel = useRef<HTMLDivElement>(null);
  const activeKey = useRef(key);
  activeKey.current = key;
  const moreRequest = useRef<object | null>(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const [sentinelVisible, setSentinelVisible] = useState(false);
  const [moreError, setMoreError] = useState<string>();
  const hasObserver = typeof IntersectionObserver !== 'undefined';
  // biome-ignore lint/correctness/useExhaustiveDependencies: Cancel appended-page work whenever the query or explicit retry changes.
  useEffect(() => {
    moreRequest.current = null;
    setMoreBusy(false);
    setSentinelVisible(false);
    setMoreError(undefined);
    return () => {
      moreRequest.current = null;
    };
  }, [key, retry]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset pagination when the catalogue scope changes.
  useEffect(() => {
    setSeries(empty);
    setSeriesCursor(undefined);
  }, [gameId, language]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry explicitly refreshes the series request.
  useEffect(() => {
    if (!setsView || language === 'all') return;
    let active = true;
    setSeriesBusy(true);
    setSeriesError(false);
    void catalog
      .browse('series', { gameId, language, size: 24, cursor: seriesCursor })
      .then((result) => {
        if (active)
          setSeries((previous) => ({
            ...result,
            items: seriesCursor
              ? [
                  ...previous.items,
                  ...result.items.filter(
                    (item) => !previous.items.some((old) => old.id === item.id),
                  ),
                ]
              : result.items,
          }));
      })
      .catch(() => {
        if (active) setSeriesError(true);
      })
      .finally(() => {
        if (active) setSeriesBusy(false);
      });
    return () => {
      active = false;
    };
  }, [gameId, language, setsView, seriesCursor, retry]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry explicitly refreshes available games.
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
  }, [retry]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: The URL key includes every query parameter and view; retry explicitly refreshes the request.
  useEffect(() => {
    let active = true;
    setState({ key, page: empty, busy: true });
    const task = cardId
      ? catalog.detail({
          gameId,
          language: cardLanguage,
          kind: 'card',
          id: cardId,
          cursor,
          size: 24,
        })
      : searching
        ? catalog.search({
            gameId,
            language,
            setId: setId || undefined,
            query,
            speciesId,
            category: category || undefined,
            cursor,
            size: 24,
          })
        : catalog.browse(setsView || seriesId || category ? 'sets' : 'series', {
            gameId,
            language,
            seriesId: seriesId || undefined,
            category: category || undefined,
            cursor,
            size: 24,
          });
    void task
      .then((page) => {
        if (active)
          setState({
            key,
            page,
            item: 'item' in page ? (page.item as CatalogRecord) : undefined,
            busy: false,
          });
      })
      .catch(() => {
        if (active)
          setState({ key, page: empty, busy: false, error: catalogMessage('unavailable') });
      });
    return () => {
      active = false;
    };
  }, [key, retry]);
  const navigate = (changes: Record<string, string | undefined>, reset = false) => {
    const next = reset
      ? new URLSearchParams({ game: gameId, language })
      : new URLSearchParams(params);
    next.delete('cursor');
    if (!('printing' in changes)) next.delete('printing');
    for (const [key, value] of Object.entries(changes))
      value ? next.set(key, value) : next.delete(key);
    setParams(next);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: Commit the latest input after typing pauses; URL navigation synchronizes draftQuery above.
  useEffect(() => {
    if (draftQuery === query) return;
    const timer = window.setTimeout(
      () =>
        navigate({
          query: draftQuery,
          species: undefined,
          cardLanguage: undefined,
          card: undefined,
          series: setId ? seriesId : undefined,
        }),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [draftQuery, query, setId, seriesId]);
  const page = state.key === key ? state.page : empty;
  const mode = cardId
    ? 'printings'
    : searching
      ? 'cards'
      : setsView || seriesId || category
        ? 'sets'
        : 'series';
  const loadMore = useCallback(async () => {
    if (mode !== 'cards' || !page.nextCursor || state.busy || moreRequest.current) return;
    const request = {};
    const nextCursor = page.nextCursor;
    moreRequest.current = request;
    setMoreBusy(true);
    setMoreError(undefined);
    try {
      const next = await catalog.search({
        gameId,
        language,
        setId: setId || undefined,
        query,
        speciesId,
        category: category || undefined,
        cursor: nextCursor,
        size: 24,
      });
      if (activeKey.current !== key || moreRequest.current !== request) return;
      if (!['ok', 'empty'].includes(next.status)) throw new Error(catalogMessage(next.status));
      const merged = appendCatalogPage(page, next, nextCursor);
      setState((previous) => (previous.key === key ? { ...previous, page: merged } : previous));
    } catch (error) {
      if (activeKey.current === key && moreRequest.current === request)
        setMoreError(error instanceof Error ? error.message : catalogMessage('unavailable'));
    } finally {
      if (activeKey.current === key && moreRequest.current === request) {
        moreRequest.current = null;
        setMoreBusy(false);
      }
    }
  }, [mode, page, state.busy, gameId, language, setId, query, speciesId, category, key]);
  useEffect(() => {
    if (!hasObserver || mode !== 'cards' || !page.nextCursor || state.busy) return;
    const observer = new IntersectionObserver(
      (entries) => setSentinelVisible(entries.some((entry) => entry.isIntersecting)),
      { rootMargin: '400px' },
    );
    if (sentinel.current) observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [hasObserver, mode, page.nextCursor, state.busy, key]);
  useEffect(() => {
    if (!sentinelVisible || moreBusy || moreError) return;
    // An appended page may move the sentinel before the observer delivers its next entry.
    const bounds = sentinel.current?.getBoundingClientRect();
    if (bounds && bounds.top <= window.innerHeight + 400 && bounds.bottom >= -400)
      void loadMore();
  }, [sentinelVisible, moreBusy, moreError, loadMore]);
  // Keep the indicator mounted between automatically chained (possibly empty) pages.
  const loadingMore = moreBusy || Boolean(hasObserver && sentinelVisible && page.nextCursor && !moreError);
  const groupedSets = mode === 'sets' && !seriesId;
  const groups = new Map<string, CatalogRecord[]>();
  if (groupedSets) {
    for (const item of page.items) {
      const group = item.seriesId ?? '';
      groups.set(group, [...(groups.get(group) ?? []), item]);
    }
  }
  const visibleItems = groupedSets
    ? Array.from(groups.entries())
        .sort(([a], [b]) => {
          const dateA = series.items.find((item) => item.id === a)?.releaseDate ?? '';
          const dateB = series.items.find((item) => item.id === b)?.releaseDate ?? '';
          return dateB.localeCompare(dateA) || a.localeCompare(b);
        })
        .flatMap(([, items]) => items)
    : page.items;
  const imageCredits = Array.from(
    new Set(
      [
        games.find((game) => game.id === gameId)?.attribution,
        ...page.items.map((item) => item.attribution),
        state.key === key ? state.item?.attribution : undefined,
      ].filter((credit): credit is string => Boolean(credit)),
    ),
  );
  const cardTiles = mode === 'cards' || mode === 'printings';
  return (
    <section className={`card-catalog-page catalog-mode-${mode}`}>
      <header className="catalog-heading">
        <p className="eyebrow">Le catalogue Cartelite</p>
        <div className="catalog-heading-row">
          <h1>
            {(state.key === key ? state.item?.name : undefined) ??
              (setsView ? 'Extensions' : 'Collections')}
          </h1>
          <fieldset className="catalog-language-pills" aria-label="Langues du catalogue">
            {Array.from(new Set(['fr', 'en', 'ja', language]))
              .filter((value) => value !== 'all')
              .map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={language === value}
                  onClick={() =>
                    navigate({ language: value, query, species: speciesId?.toString() }, true)
                  }
                >
                  {catalogLanguageName(value)}
                </button>
              ))}
          </fieldset>
        </div>
        <p>
          {setsView
            ? 'Retrouvez chaque extension, de la première génération aux dernières sorties. Découvrez les cartes dans leur langue d’origine.'
            : 'Une génération, une histoire, des cartes à retrouver. Explorez les séries du catalogue et leurs extensions, dans toutes les langues disponibles.'}
        </p>
        <nav className="catalog-view-tabs" aria-label="Explorer le catalogue">
          <Link
            aria-current={setsView ? 'page' : undefined}
            to={`/sets?game=${gameId}&language=${language}`}
          >
            Extensions
          </Link>
        </nav>
      </header>
      <div className="filter-bar">
        <label>
          Jeu
          <select value={gameId} onChange={(event) => navigate({ game: event.target.value }, true)}>
            {Array.from(
              new Map(
                [
                  { id: 'pokemon', name: 'Pokémon' },
                  { id: 'riftbound', name: 'Riftbound' },
                  ...games,
                ].map((game) => [game.id, game]),
              ).values(),
            ).map((game) => (
              <option key={game.id} value={game.id}>
                {game.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Langue
          <select
            value={language}
            onChange={(event) =>
              navigate(
                { language: event.target.value, query, species: speciesId?.toString() },
                true,
              )
            }
          >
            {Array.from(
              new Set([
                'all',
                language,
                ...(games.find((game) => game.id === gameId)?.languages ?? []),
              ]),
            ).map((value) => (
              <option key={value} value={value}>
                {value === 'all' ? 'Toutes les langues' : catalogLanguageName(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Catégorie
          <select
            value={category}
            onChange={(event) =>
              navigate({ category: event.target.value, card: undefined, set: undefined })
            }
          >
            {catalogCategories.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nom, extension ou numéro
          <input
            type="search"
            value={draftQuery}
            onChange={(event) => setDraftQuery(event.target.value)}
          />
        </label>
      </div>
      <nav className="card-catalog-breadcrumb" aria-label="Collection">
        <Button
          variant="outline"
          onClick={() => navigate({ language: language === 'all' ? 'fr' : language }, true)}
        >
          Ères et séries
        </Button>
        {seriesId && (
          <Button
            variant="outline"
            onClick={() => navigate({ set: undefined, card: undefined, query: undefined })}
          >
            Extensions
          </Button>
        )}
        {setId && (
          <Button variant="outline" onClick={() => navigate({ card: undefined })}>
            Les cartes
          </Button>
        )}
        <Link to="/convention">Stock disponible en boutique</Link>
      </nav>
      <LoadState
        loading={state.busy}
        error={state.error}
        retry={() => setRetry((value) => value + 1)}
      />
      {!state.busy && !state.error && (
        <p role="status">{page.suggestions?.length ? '' : catalogMessage(page.status)}</p>
      )}
      {!state.busy && !state.error && page.status === 'not_initialized' && (
        <Button variant="outline" onClick={() => setRetry((value) => value + 1)}>
          Actualiser le catalogue
        </Button>
      )}
      {!state.busy && !state.error && mode === 'cards' && catalogSpeciesMessage(page) && (
        <p role="status">{catalogSpeciesMessage(page)}</p>
      )}
      {!state.busy && !state.error && mode === 'cards' && !!page.suggestions?.length && (
        <fieldset className="filter-bar" aria-label="Suggestions de Pokémon">
          {page.suggestions.map((species) => (
            <Button
              key={species.id}
              variant="outline"
              onClick={() => navigate({ species: String(species.id) })}
            >
              {species.name}
            </Button>
          ))}
        </fieldset>
      )}
      <div
        className={`catalog-browser${setsView && language !== 'all' && !cardId ? ' has-sidebar' : ''}`}
      >
        {setsView && language !== 'all' && !cardId && (
          <aside className="catalog-series-sidebar" aria-label="Ères et séries">
            <p className="catalog-kicker">Ères et séries</p>
            <button
              type="button"
              aria-current={!seriesId ? 'true' : undefined}
              onClick={() => navigate({}, true)}
            >
              Toutes les extensions
            </button>
            {series.items.map((item) => (
              <button
                type="button"
                key={item.id}
                aria-current={seriesId === item.id ? 'true' : undefined}
                onClick={() => navigate({ series: item.id }, true)}
              >
                <span>{item.name}</span>
                {item.releaseDate && <small>{item.releaseDate.slice(0, 4)}</small>}
              </button>
            ))}
            {seriesBusy && <p role="status">Chargement des séries…</p>}
            {seriesError && (
              <button type="button" onClick={() => setRetry((value) => value + 1)}>
                Réessayer les séries
              </button>
            )}
            {series.nextCursor && (
              <button
                type="button"
                disabled={seriesBusy}
                onClick={() => setSeriesCursor(series.nextCursor ?? undefined)}
              >
                Autres séries ↓
              </button>
            )}
          </aside>
        )}
        <div className="catalog-results">
          <div className="catalog-section-heading">
            <h2>
              {cardId
                ? 'Variantes & impressions'
                : query || speciesId
                  ? 'Résultats de recherche'
                  : setId
                    ? 'Les cartes'
                    : seriesId
                      ? (series.items.find((item) => item.id === seriesId)?.name ??
                        'Les extensions')
                      : mode === 'series'
                        ? 'À travers les générations'
                        : 'Toutes les extensions'}
            </h2>
            <span>
              {page.items.length}{' '}
              {mode === 'series'
                ? 'séries'
                : mode === 'sets'
                  ? 'extensions'
                  : mode === 'cards'
                    ? 'cartes'
                    : page.items.length === 1
                      ? 'impression'
                      : 'impressions'}{' '}
              {mode === 'cards' ? 'chargées' : 'sur cette page'}
            </span>
          </div>
          <div className={cardId ? 'catalog-detail-layout' : undefined}>
            <div>
              <div className="card-catalog-grid">
                {state.busy &&
                  !visibleItems.length &&
                  skeletons.map((id) => (
                    <article
                      key={id}
                      className="card-catalog-tile card-catalog-tile--skeleton"
                      aria-hidden="true"
                    >
                      <span className="catalog-skeleton-cover public-skeleton" />
                      <span className="catalog-skeleton-line public-skeleton" />
                    </article>
                  ))}
                {visibleItems.map((item, index) => (
                  <Fragment key={item.id}>
                    {groupedSets &&
                      (index === 0 || item.seriesId !== visibleItems[index - 1]?.seriesId) && (
                        <div className="catalog-era-heading">
                          <h3>
                            {series.items.find((entry) => entry.id === item.seriesId)?.name ??
                              item.seriesId ??
                              'Autres extensions'}
                          </h3>
                          <span>
                            {groups.get(item.seriesId ?? '')?.length} extensions sur cette page
                          </span>
                        </div>
                      )}
                    <article key={item.id} className="card-catalog-tile">
                      {cardTiles ? (
                        <>
                          <button
                            type="button"
                            className="catalog-card-open"
                            aria-label={`${mode === 'cards' ? 'Voir les variantes de' : 'Voir le stock de'} ${item.name || item.variant || 'cette impression'}`}
                            onClick={() =>
                              navigate(
                                mode === 'cards'
                                  ? { card: item.id, cardLanguage: item.language }
                                  : { printing: item.id },
                              )
                            }
                          >
                            <ItemThumbnail
                              apiBase=""
                              name={item.name}
                              catalogueImageUrl={catalogImage(item, 480) ?? catalogImage(item)}
                            />
                            <h3>{item.name || item.variant || 'Impression'}</h3>
                          </button>
                          <div className="catalog-card-meta">
                            <span>{item.number || item.code}</span>
                            {language === 'all' && (
                              <span>{catalogLanguageName(item.language)}</span>
                            )}
                            {!setId && item.setName && <span>{item.setName}</span>}
                          </div>
                          <div className="catalog-variant-badges">
                            {catalogVariantBadges(item).map(({ label, symbol }) => (
                              <span className="catalog-variant-badge" data-finish={label} key={label}>
                                {symbol && <span aria-hidden="true">{symbol} </span>}{label}
                              </span>
                            ))}
                            {catalogImageNotice(item) && (
                              <small title={item.borrowedFromPrintingId ? 'Image d’une autre impression ; le rendu peut différer.' : undefined}>
                                {catalogImageNotice(item)}
                              </small>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <CatalogCover
                            item={item}
                            kind={mode}
                            index={index}
                            version={page.version}
                            onOpen={() =>
                              navigate(mode === 'series' ? { series: item.id } : { set: item.id })
                            }
                          />
                          <div className="catalog-tile-copy">
                            <div className="catalog-tile-title">
                              <h2>{item.name || item.variant || 'Impression'}</h2>
                              {mode === 'sets' && item.code && (
                                <span className="catalog-set-code">
                                  {item.code.replace(/\s+(FR|EN|JA|DE|ES|IT|PT|KO|ZH)$/i, '')}
                                </span>
                              )}
                            </div>


                            <Button
                              variant="outline"
                              onClick={() =>
                                navigate(mode === 'series' ? { series: item.id } : { set: item.id })
                              }
                            >
                              {mode === 'series' ? 'Voir les extensions' : 'Voir les cartes'}
                            </Button>
                          </div>
                        </>
                      )}
                    </article>
                  </Fragment>
                ))}
              </div>
              {mode === 'cards' ? (
                <div
                  ref={sentinel}
                  className="catalog-scroll-status"
                  aria-live="polite"
                  aria-busy={loadingMore}
                >
                  {loadingMore && <p>Chargement des cartes suivantes…</p>}
                  {moreError && (
                    <>
                      <p role="alert">{moreError}</p>
                      <Button variant="outline" onClick={() => void loadMore()}>
                        Réessayer
                      </Button>
                    </>
                  )}
                  {!hasObserver && page.nextCursor && !moreBusy && !moreError && (
                    <Button variant="outline" onClick={() => void loadMore()}>
                      Charger plus de cartes
                    </Button>
                  )}
                  {!page.nextCursor && page.items.length > 0 && (
                    <p>Toutes les cartes de cette recherche sont affichées.</p>
                  )}
                </div>
              ) : (
                <div className="card-catalog-pagination">
                  {cursor && (
                    <Button variant="outline" onClick={() => navigate({ cursor: undefined })}>
                      Première page
                    </Button>
                  )}
                  {page.nextCursor && (
                    <Button
                      variant="outline"
                      disabled={state.busy}
                      onClick={() => navigate({ cursor: page.nextCursor ?? undefined })}
                    >
                      Page suivante
                    </Button>
                  )}
                </div>
              )}
            </div>
            {cardId && (
              <CatalogStockList
                key={`${cardId}:${printingId}`}
                cardId={cardId}
                printingId={printingId}
              />
            )}
          </div>
        </div>
      </div>
      {imageCredits.length > 0 && (
        <footer className="card-catalog-attribution">
          <p>
            Source des images et des données du catalogue :{' '}
            <a href="https://www.cardcorpus.com">CardCorpus</a>.
          </p>
          {imageCredits.map((credit) => (
            <p key={credit}>{credit}</p>
          ))}
        </footer>
      )}
    </section>
  );
}
