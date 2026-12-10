import { CatalogBrowse } from '../shared/CatalogBrowse';
import { SelectionField } from '../../components/forms/SelectionField';
import { usePhotoScanner } from '../scanner/ScannerProvider';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import {
  catalogImage,
  catalogSelection,
  catalogImageLabel,
  catalogMessage,
  catalogLanguageName,
  type CatalogGame,
} from '../../../../../packages/domain/src/localCatalog';
import type { CatalogueReference } from '../../../../../packages/domain/src/cardCatalogue';
import { catalog } from '../../data/catalogClient';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ScrollView, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import type { PurchaseDraft } from '../../data/apiRepository';
import { emptyDraft } from '../../data/newPurchaseDraft';
import { usePurchaseDraft } from './PurchaseDraftProvider';
import { PurchaseLineForm } from './PurchaseLineForm';
import { PurchaseValuation } from './PurchaseValuation';
import { FormField } from '../../components/forms/FormField';
import { LoadState } from '../../components/workspace/LoadState';
import { RecordCard } from '../../components/workspace/RecordCard';
import { PurchaseLayout } from '../../layouts/PurchaseLayout';
import { useOpenPage } from '../../navigation/useOpenPage';
import { usePalette } from '../../theme/usePalette';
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
export function PurchaseCards() {
  const drafts = usePurchaseDraft(),
    open = useOpenPage(),
    colors = usePalette(),
    [retry, setRetry] = useState(0);
  const { query, tcg, language, page, editing, cursors } = drafts.cardsUi;
  const [browsing, setBrowsing] = useState(false);
  const [games, setGames] = useState<CatalogGame[]>([]);
  const setCursors = (
    next: (string | undefined)[] | ((previous: (string | undefined)[]) => (string | undefined)[]),
  ) =>
    drafts.updateCardsUi((previous) => ({
      cursors: typeof next === 'function' ? next(previous.cursors) : next,
    }));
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
  const openScanner = usePhotoScanner('purchase', drafts.active.id, (selection) => {
    const { recognition } = selection;
    if (!drafts.ready) return false;
    const row = {
      ...emptyDraft(),
      key: Crypto.randomUUID(),
      included: true,
      tcg: 'pokemon' as const,
      photo: null,
      ...(recognition
        ? {
            name: recognition.card.name,
            series: recognition.card.setName,
            identifier: recognition.card.printedNumber,
            language: recognition.language,
            catalogueReference: recognition.card.reference,
            catalogueImageUrl: recognition.card.image?.startsWith('https://')
              ? recognition.card.image
              : '',
          }
        : {}),
    };
    drafts.setRows((rows) => [...rows, row]);
    drafts.updateCardsUi({ editing: row.key });
    return true;
  });
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const setQuery = (query: string) => drafts.updateCardsUi({ query });
  const setTcg = (tcg: typeof drafts.cardsUi.tcg) => drafts.updateCardsUi({ tcg });
  const setLanguage = (language: typeof drafts.cardsUi.language) =>
    drafts.updateCardsUi({ language });
  const setPage = (page: number | ((previous: number) => number)) =>
    drafts.updateCardsUi((previous) => ({
      page: typeof page === 'function' ? page(previous.page) : page,
    }));
  const setEditing = (editing: string) => {
    drafts.updateCardsUi({ editing });
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const selectedRow = drafts.active.rows.find((row) => row.key === editing);
  const key = JSON.stringify([query, tcg, language, page]),
    [state, setState] = useState<{
      key: string;
      rows: Result[];
      more: boolean;
      error?: string;
      message?: string;
      busy: boolean;
    }>({ key: '', rows: [], more: false, busy: false });
  useEffect(() => {
    let active = true;
    if (!query.trim() || tcg === 'other') {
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
            cursor: cursors[page - 1],
            size: 24,
          });
          if (active) {
            setState({
              key,
              rows: result.items.map((card) => ({
                id: card.id,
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
  }, [key, retry]);
  const results = state.key === key ? state.rows : [];
  function add(card?: Result) {
    const row = {
      ...emptyDraft(),
      key: Crypto.randomUUID(),
      included: true,
      tcg,
      language: (card?.language ?? language) as PurchaseDraft['language'],
      name: card?.name ?? query,
      series: card?.series ?? '',
      identifier: card?.number ?? '',
      catalogueReference: card?.reference,
      catalogueImageUrl: card?.image ?? '',
    };
    drafts.setRows((rows) => [...rows, row]);
    setEditing(row.key);
  }
  const editor = (row: PurchaseDraft) => (
    <PurchaseLineForm
      key={row.key}
      row={row}
      onChange={(next) =>
        drafts.setRows((rows) => rows.map((value) => (value.key === row.key ? next : value)))
      }
      onRemove={() => drafts.setRows((rows) => rows.filter((value) => value.key !== row.key))}
    />
  );
  return (
    <PurchaseLayout
      id="purchaseCards"
      scrollRef={scroll}
      search={
        <FormField
          label="Rechercher une carte"
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            setPage(1);
            setCursors([undefined]);
          }}
        />
      }
      actions={
        <Button isDisabled={!drafts.active.rows.length} onPress={() => open('purchaseReview')}>
          <Button.Label>Vérifier le rachat</Button.Label>
        </Button>
      }
    >
      <Button variant="secondary" isDisabled={!drafts.ready} onPress={openScanner}>
        <Button.Label>Scanner une carte</Button.Label>
      </Button>
      {selectedRow && editor(selectedRow)}
      {!!drafts.active.rows.length && !selectedRow && (
        <PurchaseValuation rows={drafts.active.rows} setRows={drafts.setRows} />
      )}
      {!!drafts.active.rows.length && (
        <Text accessibilityRole="header" style={{ fontWeight: '600', color: colors.foreground }}>
          Cartes du rachat ({drafts.active.rows.length})
        </Text>
      )}
      {drafts.active.rows.map((row) => (
        <RecordCard
          key={row.key}
          title={row.name.trim() || 'Carte à compléter'}
          description={[row.series, row.identifier].filter(Boolean).join(' · ')}
          value={row.key === editing ? 'En cours de modification' : 'Modifier cette carte'}
          onPress={() => setEditing(row.key)}
        />
      ))}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 130 }}>
          <SelectionField
            label="Jeu"
            value={tcg}
            options={[
              { value: 'pokemon', label: 'Pokémon' },
              { value: 'riftbound', label: 'Riftbound' },
              { value: 'other', label: 'Manuel' },
            ]}
            onChange={(value) => {
              setTcg(value as typeof tcg);
              setPage(1);
              setCursors([undefined]);
            }}
          />
        </View>
        <View style={{ flex: 1, minWidth: 130 }}>
          <SelectionField
            label="Langue"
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
        </View>
      </View>
      <Button variant="secondary" onPress={() => add()}>
        <Button.Label>Ajouter manuellement</Button.Label>
      </Button>
      {tcg !== 'other' && (
        <Button variant="secondary" onPress={() => setBrowsing((value) => !value)}>
          <Button.Label>
            {browsing ? 'Fermer les collections' : 'Explorer les collections'}
          </Button.Label>
        </Button>
      )}
      {browsing && tcg !== 'other' && (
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
      <LoadState
        loading={state.busy}
        error={state.error}
        retry={() => setRetry((value) => value + 1)}
      />
      {state.key === key && !!state.message && (
        <Text style={{ color: colors.foreground }}>{state.message}</Text>
      )}
      {results.map((card) => (
        <RecordCard
          key={card.id}
          leading={<CatalogueThumbnail image={card.image} name={card.name} />}
          title={card.name}
          description={[card.series, card.number, card.imageLabel].filter(Boolean).join(' · ')}
          value="Ajouter"
          onPress={() => add(card)}
        />
      ))}
      {(results.length > 0 || state.more || page > 1) && (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button
            variant="secondary"
            isDisabled={page === 1 || state.busy}
            onPress={() => setPage((value) => value - 1)}
          >
            <Button.Label>Précédent</Button.Label>
          </Button>
          <Button
            variant="secondary"
            isDisabled={!state.more || state.busy}
            onPress={() => setPage((value) => value + 1)}
          >
            <Button.Label>Suivant</Button.Label>
          </Button>
        </View>
      )}
    </PurchaseLayout>
  );
}
