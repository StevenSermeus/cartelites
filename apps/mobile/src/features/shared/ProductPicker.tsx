import { Button } from 'heroui-native/button';
import { type ReactNode, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { CatalogueReference } from '../../../../../packages/domain/src/cardCatalogue';
import {
  type CatalogGame,
  catalogImage,
  catalogImageLabel,
  catalogLanguageName,
  catalogMessage,
  catalogSelection,
} from '../../../../../packages/domain/src/localCatalog';
import { SearchField } from '../../components/forms/SearchField';
import { SelectionField } from '../../components/forms/SelectionField';
import { LoadState } from '../../components/workspace/LoadState';
import { SectionTitle } from '../../components/workspace/PageHeading';
import { Pagination } from '../../components/workspace/Pagination';
import { RecordCard } from '../../components/workspace/RecordCard';
import { SegmentedControl } from '../../components/workspace/SegmentedControl';
import { catalog } from '../../data/catalogClient';
import { usePalette } from '../../theme/usePalette';
import { CatalogBrowse } from './CatalogBrowse';
import { CatalogueThumbnail } from './CatalogueThumbnail';
import { type ProductType, ProductTypePicker } from './ProductTypePicker';
export type ProductSelection = {
  id?: string;
  productType: ProductType;
  tcg: 'pokemon' | 'riftbound' | 'other';
  name: string;
  number: string;
  series: string;
  image?: string;
  setId?: string;
  reference?: CatalogueReference;
  imageLabel?: string;
  language?: string;
};
export function ProductPicker({
  onSelect,
  scanner,
  disabled = false,
}: {
  onSelect: (product: ProductSelection) => void;
  scanner?: ReactNode;
  disabled?: boolean;
}) {
  const colors = usePalette();
  const [productType, setProductType] = useState<ProductType>('card');
  const [query, setQuery] = useState('');
  const [tcg, setTcg] = useState<'pokemon' | 'riftbound' | 'other'>('pokemon');
  const [language, setLanguage] = useState('fr');
  const [page, setPage] = useState(1);
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const [retry, setRetry] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const [games, setGames] = useState<CatalogGame[]>([]);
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
  const cursor = cursors[page - 1];
  const key = JSON.stringify([query, tcg, language, page, productType, retry]),
    [state, setState] = useState<{
      key: string;
      rows: ProductSelection[];
      more: boolean;
      error?: string;
      message?: string;
      busy: boolean;
    }>({ key: '', rows: [], more: false, busy: false });
  useEffect(() => {
    let active = true;
    if (!query.trim() || tcg === 'other' || productType !== 'card') {
      setState({ key, rows: [], more: false, busy: false });
      return;
    }
    setState({ key, rows: [], more: false, busy: true });
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await catalog.search({
            gameId: tcg,
            query,
            language,
            cursor,
            size: 24,
          });
          if (active) {
            setState({
              key,
              rows: result.items.map((card) => ({
                id: card.id,
                productType: 'card',
                tcg,
                name: card.name,
                number: card.number ?? '',
                series: card.setName ?? '',
                setId: card.setId,
                image: catalogImage(card),
                imageLabel: catalogImageLabel(card),
                ...catalogSelection(card, result.version),
              })),
              more: !!result.nextCursor,
              busy: false,
              message: catalogMessage(result.status),
            });
            setCursors((previous) => [
              ...previous.slice(0, page),
              ...(result.nextCursor ? [result.nextCursor] : []),
            ]);
          }
        } catch (reason) {
          if (active)
            setState({
              key,
              rows: [],
              more: false,
              busy: false,
              error: reason instanceof Error ? reason.message : 'Recherche indisponible.',
            });
        }
      })();
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, productType, cursor, query, tcg, page, language]);
  const results = state.key === key ? state.rows : [];
  function add(card?: Partial<ProductSelection>) {
    onSelect({ name: query.trim(), number: '', series: '', language, ...card, productType, tcg });
  }
  const searching = !!query.trim() && tcg !== 'other' && productType === 'card';
  const resultsSection = (
    <>
      <SectionTitle label="Ajouter un article" />
      <ProductTypePicker
        value={productType}
        onChange={(value) => {
          setProductType(value);
          setQuery('');
          setPage(1);
          setCursors([undefined]);
          setBrowsing(false);
        }}
      />
      {productType === 'card' && (
        <>
          <SegmentedControl
            value={tcg}
            options={[
              { id: 'pokemon', label: 'Pokémon' },
              { id: 'riftbound', label: 'Riftbound' },
              { id: 'other', label: 'Saisie libre' },
            ]}
            onChange={(value) => {
              setTcg(value);
              setPage(1);
              setCursors([undefined]);
            }}
          />
          {productType === 'card' && tcg !== 'other' && (
            <SelectionField
              label="Langue du catalogue"
              value={language}
              options={Array.from(
                new Set([language, ...(games.find((item) => item.id === tcg)?.languages ?? [])]),
              ).map((value) => ({ value, label: catalogLanguageName(value) }))}
              onChange={(value) => {
                setLanguage(value as typeof language);
                setPage(1);
                setCursors([undefined]);
              }}
            />
          )}
        </>
      )}
      <SearchField
        label={
          productType === 'card'
            ? 'Nom, série ou numéro de carte'
            : 'Nom du produit (display, booster, coffret…)'
        }
        value={query}
        onChangeText={(value) => {
          setQuery(value);
          setPage(1);
          setCursors([undefined]);
        }}
        trailing={productType === 'card' ? scanner : undefined}
      />
      <LoadState
        loading={state.busy}
        error={state.error}
        retry={() => setRetry((value) => value + 1)}
        empty={
          searching && !state.busy && !state.error && state.key === key && !results.length
            ? state.more
              ? 'Aucune carte dans cette tranche du catalogue. Passez à la page suivante pour poursuivre la recherche.'
              : 'Aucune carte trouvée. Essayez un autre nom ou ajoutez-la manuellement.'
            : undefined
        }
      />
      {state.key === key && !!state.message && (
        <Text style={{ color: colors.muted }}>{state.message}</Text>
      )}
      {results.map((card) => (
        <RecordCard
          key={card.id}
          leading={<CatalogueThumbnail image={card.image} name={card.name} size="small" />}
          title={card.name}
          description={[card.series, card.number, card.imageLabel].filter(Boolean).join(' · ')}
          value="Ajouter"
          onPress={() => add(card)}
        />
      ))}
      {(results.length > 0 || state.more || page > 1) && (
        <Pagination
          page={page}
          hasPrevious={page > 1}
          hasNext={state.more}
          busy={state.busy}
          previous={() => setPage((value) => value - 1)}
          next={() => setPage((value) => value + 1)}
        />
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" isDisabled={disabled} onPress={() => add()}>
            <Button.Label>
              {query.trim() ? `Ajouter « ${query.trim()} »` : 'Saisie manuelle'}
            </Button.Label>
          </Button>
        </View>
        {productType === 'card' && tcg !== 'other' && (
          <View style={{ flex: 1 }}>
            <Button variant="secondary" onPress={() => setBrowsing((value) => !value)}>
              <Button.Label>{browsing ? 'Fermer' : 'Collections'}</Button.Label>
            </Button>
          </View>
        )}
      </View>
      {productType === 'card' && browsing && tcg !== 'other' && (
        <CatalogBrowse
          key={`${tcg}:${language}`}
          gameId={tcg}
          language={language}
          onSelect={(card, version) =>
            add({
              id: card.id,
              name: card.name,
              number: card.number ?? '',
              series: card.setName ?? '',
              image: catalogImage(card),
              imageLabel: catalogImageLabel(card),
              ...catalogSelection(card, version),
            })
          }
        />
      )}
    </>
  );
  return (
    <View
      pointerEvents={disabled ? 'none' : 'auto'}
      style={{ gap: 12, opacity: disabled ? 0.5 : 1 }}
    >
      {resultsSection}
    </View>
  );
}
