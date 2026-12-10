import { SelectionField } from '../../components/forms/SelectionField';
import { FormField } from '../../components/forms/FormField';
import { CatalogStockList } from './CatalogStockList';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { catalog } from '../../data/catalogClient';
import {
  catalogCategories,
  catalogImage,
  catalogReleaseLabel,
  catalogImageLabel,
  catalogMessage,
  catalogSpeciesMessage,
  catalogLanguageName,
  type CatalogRecord,
  type CatalogPage,
} from '../../../../../packages/domain/src/localCatalog';
import { CatalogueThumbnail } from './CatalogueThumbnail';
import { RecordCard } from '../../components/workspace/RecordCard';
import { LoadState } from '../../components/workspace/LoadState';
import { usePalette } from '../../theme/usePalette';
type BrowseProps = {
  gameId: string;
  language: string;
  onSelect: (card: CatalogRecord, version: string) => void;
};
export function CatalogBrowse(props: BrowseProps) {
  return <CatalogBrowseContent key={`${props.gameId}:${props.language}`} {...props} />;
}
function CatalogBrowseContent({
  gameId,
  language,
  onSelect,
}: {
  gameId: string;
  language: string;
  onSelect: (card: CatalogRecord, version: string) => void;
}) {
  const colors = usePalette();
  const [category, setCategory] = useState(''),
    [query, setQuery] = useState('');
  const [speciesId, setSpeciesId] = useState<number>();
  const [allLanguages, setAllLanguages] = useState(false);
  const [series, setSeries] = useState<CatalogRecord>(),
    [set, setSet] = useState<CatalogRecord>(),
    [card, setCard] = useState<CatalogRecord>();
  const [printingId, setPrintingId] = useState<string>();
  const [cursor, setCursor] = useState<string>(),
    [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ page?: CatalogPage; busy: boolean; error?: string }>({
    busy: true,
  });
  const searching = Boolean(set || query || speciesId || allLanguages);
  useEffect(() => {
    let active = true;
    setState({ busy: true });
    const task = card
      ? catalog.detail({
          gameId,
          language: card.language,
          kind: 'card',
          id: card.id,
          cursor,
          size: 24,
        })
      : searching
        ? catalog.search({
            gameId,
            language: allLanguages ? 'all' : language,
            setId: set?.id,
            query,
            speciesId,
            category: category || undefined,
            cursor,
            size: 24,
          })
        : catalog.browse(series || category ? 'sets' : 'series', {
            gameId,
            language,
            seriesId: series?.id,
            category: category || undefined,
            cursor,
            size: 24,
          });
    void task
      .then((page) => {
        if (active) setState({ page, busy: false });
      })
      .catch(() => {
        if (active) setState({ busy: false, error: catalogMessage('unavailable') });
      });
    return () => {
      active = false;
    };
  }, [
    gameId,
    language,
    series?.id,
    set?.id,
    card?.id,
    category,
    query,
    speciesId,
    allLanguages,
    cursor,
    retry,
  ]);
  const reset = () => {
    setSeries(undefined);
    setSet(undefined);
    setCard(undefined);
    setCursor(undefined);
    setPrintingId(undefined);
    setQuery('');
    setSpeciesId(undefined);
    setAllLanguages(false);
    setCategory('');
  };
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header" style={{ fontWeight: '600', color: colors.foreground }}>
        {card?.name ??
          set?.name ??
          (searching ? 'Recherche de cartes' : (series?.name ?? 'Ères et séries'))}
      </Text>
      {(series || set || card || searching) && (
        <Button variant="secondary" onPress={reset}>
          <Button.Label>Toutes les séries</Button.Label>
        </Button>
      )}
      {!card && (
        <SelectionField
          label="Catégorie"
          value={category}
          options={catalogCategories.map((option) => ({ ...option }))}
          onChange={(value) => {
            setCategory(value);
            setCursor(undefined);
            setSet(undefined);
            setCard(undefined);
            setPrintingId(undefined);
            setQuery('');
            setSpeciesId(undefined);
          }}
        />
      )}
      {!card && (
        <FormField
          label={
            set
              ? 'Filtrer la checklist : Pokémon, nom ou numéro'
              : 'Pokémon, nom, extension ou numéro'
          }
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            setSpeciesId(undefined);
            setCursor(undefined);
            setPrintingId(undefined);
          }}
        />
      )}
      {!card && (
        <SelectionField
          label="Langue des cartes"
          value={allLanguages ? 'all' : language}
          options={[
            { value: language, label: catalogLanguageName(language) },
            { value: 'all', label: 'Toutes les langues' },
          ]}
          onChange={(value) => {
            setAllLanguages(value === 'all');
            setSeries(undefined);
            setSet(undefined);
            setCursor(undefined);
          }}
        />
      )}
      {card && (
        <Button
          variant="secondary"
          onPress={() => {
            setCard(undefined);
            setPrintingId(undefined);
            setCursor(undefined);
          }}
        >
          <Button.Label>Retour à la checklist</Button.Label>
        </Button>
      )}
      <LoadState
        loading={state.busy}
        error={state.error}
        retry={() => setRetry((value) => value + 1)}
      />
      {state.page && (
        <Text style={{ color: colors.foreground }}>
          {state.page.suggestions?.length ? '' : catalogMessage(state.page.status)}
        </Text>
      )}
      {state.page?.status === 'not_initialized' && (
        <Button variant="secondary" onPress={() => setRetry((value) => value + 1)}>
          <Button.Label>Actualiser le catalogue</Button.Label>
        </Button>
      )}
      {!card && state.page && catalogSpeciesMessage(state.page) && (
        <Text style={{ color: colors.foreground }} accessibilityLiveRegion="polite">
          {catalogSpeciesMessage(state.page)}
        </Text>
      )}
      {!card &&
        state.page?.suggestions?.map((species) => (
          <Button
            key={species.id}
            variant="secondary"
            onPress={() => {
              setSpeciesId(species.id);
              setCursor(undefined);
            }}
          >
            <Button.Label>{species.name}</Button.Label>
          </Button>
        ))}
      {state.page?.items.map((item) => (
        <View key={item.id} style={{ gap: 8 }}>
          <RecordCard
            title={item.name || item.variant || 'Impression'}
            leading={
              searching || card ? (
                <CatalogueThumbnail image={catalogImage(item)} name={item.name} />
              ) : undefined
            }
            description={[
              item.code,
              item.number,
              catalogLanguageName(item.language),
              item.category,
              catalogReleaseLabel(item),
              catalogImageLabel(item),
            ]
              .filter(Boolean)
              .join(' · ')}
            value={
              card
                ? undefined
                : searching
                  ? 'Voir les variantes'
                  : series || category
                    ? 'Voir la checklist'
                    : 'Voir les extensions'
            }
            onPress={
              card
                ? undefined
                : () => {
                    setCursor(undefined);
                    if (searching) setCard(item);
                    else if (series || category) setSet(item);
                    else setSeries(item);
                  }
            }
          />
          {card && (
            <Button variant="secondary" onPress={() => setPrintingId(item.id)}>
              <Button.Label>Stock de cette impression</Button.Label>
            </Button>
          )}
          {searching && !card && state.page?.version && (
            <Button variant="secondary" onPress={() => onSelect(item, state.page!.version!)}>
              <Button.Label>Ajouter cette carte</Button.Label>
            </Button>
          )}
        </View>
      ))}
      {card && (
        <CatalogStockList
          key={`${card.id}:${printingId}`}
          cardId={card.id}
          printingId={printingId}
        />
      )}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {cursor && (
          <Button variant="secondary" onPress={() => setCursor(undefined)}>
            <Button.Label>Première page</Button.Label>
          </Button>
        )}
        {state.page?.nextCursor && (
          <Button variant="secondary" onPress={() => setCursor(state.page!.nextCursor!)}>
            <Button.Label>Page suivante</Button.Label>
          </Button>
        )}
      </View>
    </View>
  );
}
