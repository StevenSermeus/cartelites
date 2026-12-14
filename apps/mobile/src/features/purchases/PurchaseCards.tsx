import { expandPurchaseQuantity } from '../../../../../packages/domain/src/purchaseQuantity';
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
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { ScanLine } from 'lucide-react-native';
import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import type { PurchaseDraft } from '../../data/apiRepository';
import { emptyDraft } from '../../data/newPurchaseDraft';
import { usePurchaseDraft } from './PurchaseDraftProvider';
import { PurchaseLineForm } from './PurchaseLineForm';
import { PurchaseValuation } from './PurchaseValuation';
import { SearchField } from '../../components/forms/SearchField';
import { SegmentedControl } from '../../components/workspace/SegmentedControl';
import { SectionTitle } from '../../components/workspace/PageHeading';
import { Pagination } from '../../components/workspace/Pagination';
import { SheetHeader } from '../../components/flow/SheetHeader';
import { BackdropSafeArea } from '../../components/workspace/BackdropSafeArea';
import { MotionModal } from '../shared/MotionModal';
import { purchaseEntryValue } from '../../../../../packages/domain/src/purchaseEntry';
import { formatShopMoney } from '../../theme/shopFormatting';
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
  const openScanner = usePhotoScanner('purchase', drafts.active.id, (selections) => {
    if (!drafts.ready) return false;
    const added = selections.map(({ recognition }) => ({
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
    }));
    drafts.setRows((rows) => [...rows, ...added]);
    if (added[0]) drafts.updateCardsUi({ editing: added[0].key });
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
  const setEditing = (editing: string) => drafts.updateCardsUi({ editing });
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
  const thumbnail = (row: PurchaseDraft) => (
    <CatalogueThumbnail image={row.catalogueImageUrl || undefined} name={row.name} size="small" />
  );
  const rowsSection = !!drafts.active.rows.length && (
    <>
      <SectionTitle label={`Dans ce rachat (${drafts.active.rows.length})`} />
      {drafts.active.rows.map((row) => {
        const value = purchaseEntryValue(row);
        return (
          <RecordCard
            key={row.key}
            leading={thumbnail(row)}
            title={row.name.trim() || 'Carte à compléter'}
            description={
              [row.series, row.identifier, value && `${row.discountPercent} % de la cote`]
                .filter(Boolean)
                .join(' · ') || 'Touchez pour compléter'
            }
            value={value ? formatShopMoney(value.purchaseCents / 100) : 'Prix à compléter'}
            onPress={() => setEditing(row.key)}
          />
        );
      })}
      <PurchaseValuation rows={drafts.active.rows} setRows={drafts.setRows} />
    </>
  );
  const searching = !!query.trim() && tcg !== 'other';
  const resultsSection = (
    <>
      <SectionTitle label="Ajouter des cartes" />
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
      {tcg !== 'other' && (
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
          <Button variant="secondary" onPress={() => add()}>
            <Button.Label>
              {query.trim() ? `Ajouter « ${query.trim()} »` : 'Saisie manuelle'}
            </Button.Label>
          </Button>
        </View>
        {tcg !== 'other' && (
          <View style={{ flex: 1 }}>
            <Button variant="secondary" onPress={() => setBrowsing((value) => !value)}>
              <Button.Label>{browsing ? 'Fermer' : 'Collections'}</Button.Label>
            </Button>
          </View>
        )}
      </View>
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
    </>
  );
  return (
    <PurchaseLayout
      id="purchaseCards"
      scrollRef={scroll}
      search={
        <SearchField
          label="Nom, série ou numéro de carte"
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            setPage(1);
            setCursors([undefined]);
          }}
          trailing={
            <Button
              isIconOnly
              accessibilityLabel="Scanner une carte"
              isDisabled={!drafts.ready}
              onPress={openScanner}
              style={{ width: 48, height: 48 }}
            >
              <ScanLine size={22} color={colors.onPrimary} />
            </Button>
          }
        />
      }
      actions={
        <Button isDisabled={!drafts.active.rows.length} onPress={() => open('purchaseReview')}>
          <Button.Label>Vérifier le rachat</Button.Label>
        </Button>
      }
    >
      {searching ? resultsSection : rowsSection}
      {searching ? rowsSection : resultsSection}
      <MotionModal
        visible={!!selectedRow}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => drafts.updateCardsUi({ editing: '' })}
      >
        <BackdropSafeArea>
          <SheetHeader
            title="Carte du rachat"
            backLabel="Fermer"
            onBack={() => drafts.updateCardsUi({ editing: '' })}
            action={{ label: 'OK', onPress: () => drafts.updateCardsUi({ editing: '' }) }}
          />
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{ padding: 20, paddingBottom: 40 }}
            >
              {selectedRow && (
                <PurchaseLineForm
                  key={selectedRow.key}
                  row={selectedRow}
                  rowCount={drafts.active.rows.length}
                  onQuantity={(quantity) =>
                    drafts.setRows((rows) =>
                      expandPurchaseQuantity(rows, selectedRow.key, quantity, () =>
                        Crypto.randomUUID(),
                      ),
                    )
                  }
                  onChange={(next) =>
                    drafts.setRows((rows) =>
                      rows.map((value) => (value.key === selectedRow.key ? next : value)),
                    )
                  }
                  onRemove={() =>
                    drafts.setRows((rows) => rows.filter((value) => value.key !== selectedRow.key))
                  }
                />
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </BackdropSafeArea>
      </MotionModal>
    </PurchaseLayout>
  );
}
