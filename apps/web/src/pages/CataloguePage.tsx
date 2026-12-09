import { languageLabel } from '../lib/cardLabels';
import { catalogueGrades } from '../../../../packages/domain/src/catalogueFilters';
import { CatalogueCard } from '../features/catalogue/CatalogueCard';
import { PriceRange } from '../features/catalogue/PriceRange';
import { Button } from '../components/ui/button';
import '../features/catalogue/catalogue.css';
import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import type { PublicCard } from '../models';
import { API } from '../realtime';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { LoadState } from '../components/workspace/LoadState';
import { Pagination } from '../components/workspace/Pagination';
import { PublicProductDetail } from '../features/public/PublicProductDetail';
type Catalogue = {
  page: PublicCard[];
  continueCursor: string;
  isDone: boolean;
  totalCount: number;
  series: string[];
  gradingCompanies: string[];
  priceRange?: { min: number; max: number };
};
export function CataloguePage() {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [facets, setFacets] = useState<Catalogue>();
  const [params, setParams] = useSearchParams(),
    { id } = useParams(),
    navigate = useNavigate();
  const filters = new URLSearchParams({
    size: ['12', '24', '48'].includes(params.get('size') || '') ? params.get('size')! : '12',
    search: params.get('q') ?? '',
    tcg: params.get('tcg') ?? 'all',
    sort: params.get('sort') ?? 'recent',
    gradingStatus: params.get('gradingStatus') ?? 'all',
  });
  for (const key of ['series', 'language', 'min', 'max', 'gradingCompany', 'gradingGrade'])
    if (params.get(key)) filters.set(key, params.get(key)!);
  const key = filters.toString(),
    [nav, setNav] = useState<{ key: string; cursors: string[] }>({ key, cursors: ['0'] }),
    cursors = nav.key === key ? nav.cursors : ['0'],
    cursor = cursors.at(-1)!;
  const [state, setState] = useState<{
      key: string;
      data?: Catalogue;
      error?: string;
      loading: boolean;
    }>({ key: '', loading: true }),
    [retry, setRetry] = useState(0),
    requestKey = `${key}&cursor=${cursor}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry explicitly reloads unchanged catalogue filters.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState({ key: requestKey, loading: true });
    const timer = setTimeout(() => {
      void fetch(`${API}/catalogue?${requestKey}`, { signal: controller.signal, cache: 'no-store' })
        .then(async (response) => {
          if (!response.ok)
            throw new Error(
              response.status === 400
                ? 'Vérifiez les filtres et les prix saisis.'
                : 'Le catalogue est momentanément indisponible.',
            );
          return response.json() as Promise<Catalogue>;
        })
        .then(
          (data) => {
            if (active) {
              setFacets(data);
              setState({ key: requestKey, data, loading: false });
            }
          },
          (reason) => {
            if (active) setState({ key: requestKey, error: reason.message, loading: false });
          },
        );
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [requestKey, retry]);
  const data = state.key === requestKey ? state.data : undefined,
    busy = state.key !== requestKey || state.loading;
  function change(field: string, value: string) {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value) next.set(field, value);
        else next.delete(field);
        return next;
      },
      { replace: true },
    );
  }
  const ceiling = Math.max(
    1,
    Math.ceil((facets?.priceRange?.max ?? 100000) / 100),
    Number(params.get('max')) || 0,
    Number(params.get('min')) || 0,
  );
  const minimum = Math.max(0, Number(params.get('min')) || 0),
    maximum = params.has('max') ? Math.max(minimum, Number(params.get('max')) || 0) : ceiling;
  return (
    <section className="catalogue-page">
      <PageHeading title="Le catalogue" description="Les articles disponibles en boutique." />
      <div className="catalogue-filters" data-expanded={filtersOpen}>
        <div className="catalogue-search">
          <PageSearch label="Nom, série ou numéro de carte" placeholder="Rechercher" />
        </div>
        <Button
          className="catalogue-filter-toggle"
          variant="outline"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          {filtersOpen ? 'Masquer les filtres' : 'Filtres'}
          {[
            'tcg',
            'language',
            'gradingStatus',
            'series',
            'gradingCompany',
            'gradingGrade',
            'min',
            'max',
          ].filter((key) => params.get(key) && params.get(key) !== 'all').length > 0
            ? ' · actifs'
            : ''}
        </Button>
        <div className="filter-bar">
          <label>
            Jeu
            <select
              value={params.get('tcg') ?? 'all'}
              onChange={(event) => change('tcg', event.target.value)}
            >
              <option value="all">Tous</option>
              <option value="pokemon">Pokémon</option>
              <option value="riftbound">Riftbound</option>
              <option value="other">Autres</option>
            </select>
          </label>
          <label>
            Langue
            <select
              value={params.get('language') ?? ''}
              onChange={(event) => change('language', event.target.value)}
            >
              <option value="">Toutes</option>
              {['fr', 'en', 'ja', 'zh'].map((value) => (
                <option key={value} value={value}>
                  {languageLabel(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Gradation
            <select
              value={params.get('gradingStatus') ?? 'all'}
              onChange={(event) => change('gradingStatus', event.target.value)}
            >
              <option value="all">Toutes</option>
              <option value="graded">Gradées</option>
              <option value="ungraded">Non gradées</option>
            </select>
          </label>
          <label>
            Trier
            <select
              value={params.get('sort') ?? 'recent'}
              onChange={(event) => change('sort', event.target.value)}
            >
              <option value="recent">Nouveautés</option>
              <option value="name">Nom</option>
              <option value="price-asc">Prix croissant</option>
              <option value="price-desc">Prix décroissant</option>
            </select>
          </label>
        </div>
        <details className="catalogue-advanced">
          <summary>Série, société et note de gradation</summary>
          <div className="filter-bar">
            {[
              {
                key: 'series',
                label: 'Série / extension',
                all: 'Toutes les séries',
                options: facets?.series ?? [],
              },
              {
                key: 'gradingCompany',
                label: 'Société de gradation',
                all: 'Toutes les sociétés',
                options: facets?.gradingCompanies ?? [],
              },
            ].map((field) => (
              <label key={field.key}>
                {field.label}
                <select
                  value={params.get(field.key) || ''}
                  onChange={(event) => change(field.key, event.target.value)}
                >
                  <option value="">{field.all}</option>
                  {params.get(field.key) && !field.options.includes(params.get(field.key)!) && (
                    <option value={params.get(field.key)!}>{params.get(field.key)}</option>
                  )}
                  {field.options.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              Note
              <select
                value={params.get('gradingGrade') || ''}
                onChange={(event) => change('gradingGrade', event.target.value)}
              >
                <option value="">Toutes les notes</option>
                {catalogueGrades
                  .filter((value) => value !== 'A')
                  .map((value) => (
                    <option key={value} value={value}>
                      {value.replace('.', ',')}
                    </option>
                  ))}
                <option value="A">A — Authentifié</option>
              </select>
            </label>
          </div>
        </details>
        <PriceRange
          minimum={minimum}
          maximum={maximum}
          ceiling={ceiling}
          disabled={!facets}
          onCommit={([min, max]) =>
            setParams(
              (previous) => {
                const next = new URLSearchParams(previous);
                if (min === 0) next.delete('min');
                else next.set('min', String(min));
                if (max === ceiling) next.delete('max');
                else next.set('max', String(max));
                return next;
              },
              { replace: true },
            )
          }
        />
        <Button
          className="catalogue-reset"
          variant="ghost"
          onClick={() =>
            setParams(
              (previous) => {
                const next = new URLSearchParams();
                for (const key of ['layout', 'size']) {
                  const value = previous.get(key);
                  if (value) next.set(key, value);
                }
                return next;
              },
              { replace: true },
            )
          }
        >
          Réinitialiser les filtres
        </Button>
        <Button
          className="catalogue-apply-mobile"
          onClick={() => {
            setFiltersOpen(false);
            document
              .querySelector('.catalogue-results-toolbar')
              ?.scrollIntoView({ block: 'start' });
          }}
        >
          Voir {data?.totalCount ?? 0} article{(data?.totalCount ?? 0) > 1 ? 's' : ''}
        </Button>
      </div>
      <LoadState
        loading={busy}
        error={state.key === requestKey ? state.error : undefined}
        retry={() => setRetry((value) => value + 1)}
        empty={data && !data.page.length ? 'Aucun article ne correspond à ces filtres.' : undefined}
      />
      <div className="catalogue-results-toolbar">
        <p aria-live="polite">
          {busy
            ? 'Recherche…'
            : `${data?.totalCount ?? 0} article${(data?.totalCount ?? 0) > 1 ? 's disponibles' : ' disponible'}`}
        </p>
        <div className="filter-bar">
          <label>
            Présentation
            <select
              value={params.get('layout') || 'grid'}
              onChange={(event) => change('layout', event.target.value)}
            >
              <option value="grid">Grille</option>
              <option value="list">Liste</option>
            </select>
          </label>
          <label>
            Articles par page
            <select
              value={params.get('size') || '12'}
              onChange={(event) => change('size', event.target.value)}
            >
              {['12', '24', '48'].map((size) => (
                <option key={size}>{size}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      <div
        className={
          params.get('layout') === 'list'
            ? 'catalogue-products catalogue-products--list'
            : 'catalogue-products'
        }
        aria-busy={busy}
      >
        {data?.page.map((card) => (
          <CatalogueCard key={card.id} card={card} query={params.toString()} />
        ))}
      </div>
      <Pagination
        page={cursors.length}
        previous={() => setNav({ key, cursors: cursors.slice(0, -1) })}
        next={() => {
          if (data) setNav({ key, cursors: [...cursors, data.continueCursor] });
        }}
        hasPrevious={cursors.length > 1}
        hasNext={!!data && !data.isDone}
        busy={busy}
      />
      {id && (
        <PublicProductDetail
          key={id}
          id={id}
          onClose={() => navigate(`/convention?${params}`, { replace: true })}
        />
      )}
    </section>
  );
}
