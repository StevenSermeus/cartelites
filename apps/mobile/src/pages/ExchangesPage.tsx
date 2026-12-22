import { type RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import { Plus, ScanLine } from 'lucide-react-native';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { type ScrollView, Text, View } from 'react-native';
import { moneyDraft, moneyInput } from '../../../../packages/domain/src/cashbook';
import {
  type Exchange,
  type ExchangeDraftLine,
  type ExchangeLine,
  emptyExchangeLine,
  exchangeComplement,
  exchangeLinesPayload,
  exchangeTotals,
  updateExchangeDraftLine,
} from '../../../../packages/domain/src/exchange';
import type { BusinessLanguage } from '../../../../packages/domain/src/scannerLanguages';
import { captureAccountScope } from '../auth/session';
import { StepProgress } from '../components/flow/StepProgress';
import { SearchField } from '../components/forms/SearchField';
import { LoadState } from '../components/workspace/LoadState';
import { RecordCard } from '../components/workspace/RecordCard';
import {
  finishFinancialAttempt,
  type Item,
  recoverFinancialAttempt,
  request,
  sharePdfFile,
} from '../data/apiRepository';
import { submittedAttempts } from '../data/purchaseAttemptStorage';
import type { SubmittedAttempt } from '../data/submittedAttempt';
import { usePagedData } from '../data/usePagedData';
import { ReceiptSigning } from '../features/documents/ReceiptSigning';
import { usePhotoScanner } from '../features/scanner/ScannerProvider';
import { CatalogueThumbnail } from '../features/shared/CatalogueThumbnail';
import { ClientPicker } from '../features/shared/ClientPicker';
import { Field } from '../features/shared/Field';
import { ItemThumbnail } from '../features/shared/ItemThumbnail';
import { Pagination } from '../features/shared/Pagination';
import { ProductEditorSheet } from '../features/shared/ProductEditorSheet';
import { ProductPicker } from '../features/shared/ProductPicker';
import { ProductTypePicker } from '../features/shared/ProductTypePicker';
import { StockItemCard } from '../features/shared/StockItemCard';
import { useResource } from '../hooks/useResource';
import { ScreenLayout } from '../layouts/ScreenLayout';
import type { RootStack } from '../navigation/types';
import { formatShopDate, formatShopMoney } from '../theme/shopFormatting';
import { usePalette } from '../theme/usePalette';

const money = (cents: number) => formatShopMoney(cents / 100);
type DraftLine = ExchangeDraftLine & { key: string; stockItem?: Item };
type Payload = {
  representative?: { name: string; capacity: string };
  sellerId: string;
  outgoing: ExchangeLine[];
  incoming: ExchangeLine[];
  direction: Exchange['direction'];
  cashCents: number;
  bankCents: number;
  occurredAt: number;
};
export function ExchangesPage() {
  const colors = usePalette(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>();
  const [step, setStep] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  function goToStep(next: number) {
    setStep(next);
    scroll.current?.scrollTo({ y: 0, animated: true });
  }
  const total = (rows: ExchangeDraftLine[]) => {
    try {
      return exchangeLinesPayload(rows).reduce((sum, row) => sum + row.valueCents, 0);
    } catch {
      return null;
    }
  };
  const [representative, setRepresentative] = useState({ name: '', capacity: '' });
  const [companyClient, setCompanyClient] = useState(false);
  const [sellerId, setSellerId] = useState(''),
    [search, setSearch] = useState('');
  const [outgoing, setOutgoing] = useState<DraftLine[]>([]),
    [incoming, setIncoming] = useState<DraftLine[]>([]);
  const [editingOutgoing, setEditingOutgoing] = useState<number | null>(null);
  const [editingIncoming, setEditingIncoming] = useState<number | null>(null);
  const [direction, setDirection] = useState<Exchange['direction']>('none');
  const [cash, setCash] = useState('0.00'),
    [bank, setBank] = useState('0.00');
  const [paymentEdited, setPaymentEdited] = useState(false);
  const [review, setReview] = useState<Payload | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<SubmittedAttempt | undefined>();
  const [ready, setReady] = useState(false),
    lock = useRef(false);
  const route = useRoute<RouteProp<RootStack, 'exchanges'>>();
  const [id, setId] = useState(route.params?.id ?? ''),
    [cursors, setCursors] = useState<string[]>([]);
  const history = useResource<{ items: Exchange[]; nextCursor: string | null }>(
    `/exchanges?size=20${cursors.length ? `&cursor=${encodeURIComponent(cursors.at(-1) ?? '')}` : ''}`,
  );
  const detail = useResource<Exchange>(id ? `/exchanges/${encodeURIComponent(id)}` : null);
  const frozen = busy || !!attempt || !ready;
  const openScanner = usePhotoScanner('exchange', 'exchange-draft', (selections) => {
    if (frozen || review) return false;
    if (incoming.length + selections.length > 100) {
      setError('Un échange peut contenir au maximum 100 articles reçus.');
      return false;
    }
    const added = selections.map(({ recognition }) => ({
      ...emptyExchangeLine(),
      key: Crypto.randomUUID(),
      tcg: 'pokemon' as const,
      ...(recognition
        ? {
            name: recognition.card.name,
            series: recognition.card.setName,
            identifier: recognition.card.printedNumber,
            language: recognition.language,
            catalogueReference: recognition.card.reference,
            catalogueImageUrl: recognition.card.image?.startsWith('https://')
              ? recognition.card.image
              : undefined,
          }
        : {}),
    }));
    setIncoming((rows) => [...rows, ...added]);
    if (added.length) setEditingIncoming(incoming.length);
    return true;
  });
  const stock = usePagedData<Item>(
    '/stock',
    { search, status: 'available', size: 10 },
    !review && !frozen,
  );
  useEffect(() => {
    let active = true;
    let previous: SubmittedAttempt | undefined;
    const refresh = async () => {
      try {
        const scope = await captureAccountScope();
        if (active) {
          const current = submittedAttempts.list(scope.owner).find((a) => a.path === '/exchanges');
          if (!current && previous?.state === 'confirmed') {
            setId((previous.result as { id: string }).id);
            setReview(null);
            setOutgoing([]);
            setStep(0);
            setIncoming([]);
            setEditingIncoming(null);
            setEditingOutgoing(null);
            setSellerId('');
            setDirection('none');
            setCash('0.00');
            setBank('0.00');
            setPaymentEdited(false);
            history.reload();
          }
          previous = current;
          setAttempt(current);
          setReady(true);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Session indisponible.');
      }
    };
    void refresh();
    const unsubscribe = submittedAttempts.subscribe(() => void refresh());
    return () => {
      active = false;
      unsubscribe();
    };
  }, [history.reload]);
  const givenValue = total(outgoing),
    receivedValue = total(incoming);
  useEffect(() => {
    if (paymentEdited || givenValue === null || receivedValue === null) return;
    const expected = exchangeComplement(givenValue, receivedValue);
    setDirection(expected.direction);
    setCash(moneyDraft(expected.cents));
    setBank('0.00');
  }, [givenValue, receivedValue, paymentEdited]);
  let paymentGap: number | null = null;
  try {
    if (givenValue !== null && receivedValue !== null) {
      const paid = direction === 'none' ? 0 : moneyInput(cash) + moneyInput(bank);
      paymentGap =
        givenValue +
        (direction === 'paid' ? paid : 0) -
        (receivedValue + (direction === 'received' ? paid : 0));
    }
  } catch {}
  const pending = attempt ? (JSON.parse(attempt.body) as Payload) : null;
  function prepare() {
    setError('');
    try {
      if (!sellerId) throw Error('Sélectionnez un client.');
      if (companyClient && (!representative.name.trim() || !representative.capacity.trim()))
        throw Error('Indiquez le nom et la fonction du représentant de l’entreprise.');
      const payload = {
        representative: companyClient ? representative : undefined,
        sellerId,
        outgoing: exchangeLinesPayload(outgoing),
        incoming: exchangeLinesPayload(incoming),
        direction,
        cashCents: direction === 'none' ? 0 : moneyInput(cash),
        bankCents: direction === 'none' ? 0 : moneyInput(bank),
        occurredAt: Date.now(),
      };
      exchangeTotals(
        payload.outgoing,
        payload.incoming,
        direction,
        payload.cashCents,
        payload.bankCents,
      );
      setReview(payload);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Échange invalide.');
    }
  }
  async function submit() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const scope = await captureAccountScope();
      const saved = attempt
        ? ((await recoverFinancialAttempt(attempt)) as { id: string })
        : await request<{ id: string }>('/exchanges', {
            operationId: Crypto.randomUUID(),
            ...review,
          });
      scope.assertActive();
      await finishFinancialAttempt('/exchanges', scope);
      scope.assertActive();
      setId(saved.id);
      setReview(null);
      setSellerId('');
      setOutgoing([]);
      setStep(0);
      setIncoming([]);
      setEditingIncoming(null);
      setEditingOutgoing(null);
      setDirection('none');
      setCash('0.00');
      setBank('0.00');
      setPaymentEdited(false);
      history.reload();
      stock.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement non confirmé.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function release() {
    try {
      const scope = await captureAccountScope();
      await finishFinancialAttempt('/exchanges', scope);
      setReview(null);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de corriger.');
    }
  }
  async function share() {
    setError('');
    try {
      const scope = await captureAccountScope();
      const pdf = await request<{ filename: string; pdfBase64: string }>(
        `/exchanges/${encodeURIComponent(id)}/pdf`,
      );
      scope.assertActive();
      await sharePdfFile(pdf.filename, pdf.pdfBase64, scope);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Partage impossible.');
    }
  }
  const update = (
    side: 'outgoing' | 'incoming',
    index: number,
    field: keyof ExchangeDraftLine,
    value: string,
  ) =>
    (side === 'outgoing' ? setOutgoing : setIncoming)((rows) =>
      rows.map((l, i) => (i === index ? updateExchangeDraftLine(l, field, value) : l)),
    );
  const tradeDisplay = (rows: ExchangeDraftLine[], index: number) => {
    try {
      return moneyDraft(exchangeLinesPayload(rows)[index].valueCents);
    } catch {
      return '';
    }
  };
  const panel = {
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.surface,
  } as const;
  const text = { color: colors.foreground, lineHeight: 22 };
  const heading = (title: string) => (
    <Text
      accessibilityRole="header"
      style={{ color: colors.foreground, fontSize: 18, fontWeight: '700' }}
    >
      {title}
    </Text>
  );
  const action = (title: string, fn: () => void, disabled = false) => (
    <Button variant="secondary" isDisabled={disabled} onPress={fn}>
      <Button.Label>{title}</Button.Label>
    </Button>
  );
  const lineImage = (
    line: Pick<ExchangeLine, 'itemId' | 'catalogueImageUrl' | 'name'>,
    large = false,
  ) => {
    const item = line.itemId
      ? outgoing.find((row) => row.itemId === line.itemId)?.stockItem
      : undefined;
    return item ? (
      <ItemThumbnail
        item={item}
        style={{ width: large ? 110 : 64, height: large ? 153 : 90, borderRadius: 8 }}
      />
    ) : (
      <CatalogueThumbnail
        image={line.catalogueImageUrl}
        name={line.name}
        size={large ? 'large' : 'regular'}
      />
    );
  };
  const lines = (side: 'outgoing' | 'incoming') =>
    (side === 'outgoing' ? outgoing : incoming).map((line, index) =>
      index !== (side === 'incoming' ? editingIncoming : editingOutgoing) ? null : (
        <View key={line.key} style={{ gap: 16 }}>
          <View style={{ alignItems: 'center' }}>{lineImage(line, true)}</View>
          {side === 'outgoing' ? (
            heading(line.name)
          ) : (
            <>
              <Field
                label="Article reçu"
                value={line.name}
                onChangeText={(v) => update(side, index, 'name', v)}
              />
              <ProductTypePicker
                value={line.productType}
                onChange={(value) =>
                  setIncoming((rows) =>
                    rows.map((row, i) =>
                      i === index
                        ? {
                            ...row,
                            productType: value,
                            catalogueReference: undefined,
                            catalogueImageUrl: undefined,
                          }
                        : row,
                    ),
                  )
                }
              />
              <Field
                label="Série"
                value={line.series}
                onChangeText={(v) => update(side, index, 'series', v)}
              />
              <Field
                label="Numéro / référence"
                value={line.identifier}
                onChangeText={(v) => update(side, index, 'identifier', v)}
              />
            </>
          )}
          <Field
            label="Quantité"
            keyboardType="decimal-pad"
            value={line.quantity}
            onChangeText={(v) => update(side, index, 'quantity', v)}
          />
          <Field
            label="Valeur de trade du lot (€)"
            keyboardType="decimal-pad"
            editable={!line.estimate}
            value={line.estimate ? tradeDisplay(incoming, index) : line.value}
            onChangeText={(v) => update(side, index, 'value', v)}
          />
          {side === 'incoming' && (
            <>
              <Field
                label="Valeur estimée du lot (€) — facultatif"
                keyboardType="decimal-pad"
                value={line.estimate}
                onChangeText={(v) => update(side, index, 'estimate', v)}
              />
              {!!line.estimate && (
                <Field
                  label="Décote (%)"
                  keyboardType="decimal-pad"
                  value={line.discount}
                  onChangeText={(v) => update(side, index, 'discount', v)}
                />
              )}
              <Field
                label="Prix de vente prévu par unité (€)"
                keyboardType="decimal-pad"
                value={line.asking}
                placeholder="À définir"
                onChangeText={(v) => update(side, index, 'asking', v)}
              />
              <Button
                variant="secondary"
                onPress={() =>
                  update(side, index, 'vatRegime', line.vatRegime === 'margin' ? 'other' : 'margin')
                }
              >
                <Button.Label>
                  {line.vatRegime === 'margin'
                    ? 'TVA : régime de la marge'
                    : 'TVA : sur prix total'}{' '}
                  · Changer
                </Button.Label>
              </Button>
              {line.vatRegime === 'other' && (
                <Field
                  label="Taux de TVA (%)"
                  keyboardType="decimal-pad"
                  value={line.taxRate}
                  onChangeText={(v) => update(side, index, 'taxRate', v)}
                />
              )}
            </>
          )}
          {action('Retirer', () => {
            setEditingIncoming(null);
            setEditingOutgoing(null);
            (side === 'outgoing' ? setOutgoing : setIncoming)((rows) =>
              rows.filter((_, i) => i !== index),
            );
          })}
        </View>
      ),
    );
  const summary = (
    value: Pick<Exchange, 'outgoing' | 'incoming' | 'direction' | 'cashCents' | 'bankCents'> &
      Partial<Exchange>,
  ) => (
    <View style={{ gap: 12 }}>
      {value.representative && (
        <Text style={text}>
          Représentant : {value.representative.name} · {value.representative.capacity}
        </Text>
      )}
      {value.client && (
        <Text style={text}>
          {value.client.name} ·{' '}
          {value.client.vatNumber ? `Entreprise · TVA ${value.client.vatNumber}` : 'Particulier'}
        </Text>
      )}
      {(['outgoing', 'incoming'] as const).map((side) => (
        <View key={side} style={{ gap: 8 }}>
          {heading(side === 'outgoing' ? 'Donné' : 'Reçu')}
          {value[side].map((line, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: This read-only financial snapshot never reorders its lines.
            <View key={index}>
              <RecordCard
                leading={lineImage(line)}
                title={line.name}
                description={`${line.quantity} × · ${[line.series, line.identifier].filter(Boolean).join(' · ')}`}
                value={money(line.valueCents)}
              />
              {line.costCents !== undefined && (
                <Text style={text}>
                  Coût réel du lot : {money(line.costCents)}
                  {line.askingPriceCents !== undefined
                    ? ` · Vente prévue / unité : ${money(line.askingPriceCents)}`
                    : ''}
                </Text>
              )}
              {line.itemId &&
                action(
                  'Fiche stock',
                  () => line.itemId && navigation.navigate('StockDetail', { id: line.itemId }),
                )}
              {line.sourceExchangeId &&
                action('Échange précédent', () => {
                  if (line.sourceExchangeId) setId(line.sourceExchangeId);
                })}
            </View>
          ))}
          <Text style={text}>
            Total : {money(value[side].reduce((n, l) => n + l.valueCents, 0))}
          </Text>
        </View>
      ))}
      <Text style={text}>
        {value.direction === 'none'
          ? 'Sans complément'
          : value.direction === 'received'
            ? 'Complément reçu'
            : 'Complément versé'}{' '}
        · Espèces : {money(value.cashCents)} · Virement : {money(value.bankCents)}
      </Text>
      {value.transferredCostCents !== undefined && (
        <Text style={text}>
          Coût transmis : {money(value.transferredCostCents)} · Gain déjà réalisé :{' '}
          {money(value.realizedGainCents ?? 0)}
        </Text>
      )}
    </View>
  );
  return (
    <ScreenLayout scrollRef={scroll}>
      <LoadState error={error} />
      {!!id && (
        <View style={panel}>
          <LoadState loading={detail.loading} error={detail.error} retry={detail.reload} />
          {detail.data && (
            <>
              {heading('Échange enregistré')}
              <Text style={text}>{detail.data.reference}</Text>
              {summary(detail.data)}
              <Text style={text}>
                {detail.data.signedReceiptId
                  ? 'Échange signé'
                  : 'Signature obligatoire · dossier à compléter'}
              </Text>
              <RepresentativeEditor
                key={detail.data._id}
                exchange={detail.data}
                onSaved={detail.reload}
              />
              {(!detail.data.client.vatNumber || detail.data.representative) && (
                <ReceiptSigning
                  key={detail.data._id}
                  kind="exchange"
                  targetId={detail.data._id}
                  allowSigning={!detail.data.signedReceiptId}
                  onSigned={() => {
                    detail.reload();
                    history.reload();
                  }}
                />
              )}
              {action(
                detail.data.signedReceiptId
                  ? 'Partager l’original signé'
                  : 'Partager l’aperçu non signé',
                () => void share(),
              )}
            </>
          )}
          {action('Fermer le détail', () => setId(''))}
        </View>
      )}
      {!pending && !review && (
        <View
          pointerEvents={frozen || review ? 'none' : 'auto'}
          accessibilityElementsHidden={!!review}
          style={{ gap: 16, opacity: frozen || review ? 0.7 : 1 }}
        >
          <StepProgress
            steps={['Client', 'Je donne', 'Je reçois', 'Complément']}
            current={step}
            onSelect={goToStep}
          />
          <View style={[panel, { display: step === 0 ? 'flex' : 'none' }]}>
            {heading('Client de l’échange')}
            <ClientPicker
              clients={[]}
              value={sellerId}
              onChange={(id) => {
                setSellerId(id);
                setRepresentative({ name: '', capacity: '' });
              }}
              onResolved={(client) => setCompanyClient(!!client.vatNumber)}
              label="Client"
              onCreate={() => {}}
            />
            {companyClient && (
              <>
                <Field
                  label="Nom et prénom du représentant"
                  value={representative.name}
                  maxLength={200}
                  onChangeText={(name) => setRepresentative((r) => ({ ...r, name }))}
                />
                <Field
                  label="Fonction dans la société"
                  value={representative.capacity}
                  maxLength={200}
                  onChangeText={(capacity) => setRepresentative((r) => ({ ...r, capacity }))}
                />
              </>
            )}
          </View>
          <View style={{ gap: 12, display: step === 1 ? 'flex' : 'none' }}>
            {outgoing.length > 0 && (
              <>
                {heading(`Dans le panier · ${outgoing.length} article(s)`)}
                {outgoing.map((line, index) => (
                  <RecordCard
                    key={line.key}
                    leading={lineImage(line)}
                    title={line.name}
                    description={`${line.quantity} × · ${[line.series, line.identifier].filter(Boolean).join(' · ')}`}
                    value={line.value ? `${line.value} €` : 'Valeur à compléter'}
                    onPress={() => setEditingOutgoing(index)}
                  />
                ))}
              </>
            )}
            {heading('Choisir dans le stock')}
            <SearchField label="Nom, série ou numéro" value={search} onChangeText={setSearch} />
            <LoadState
              loading={stock.loading}
              error={stock.error}
              retry={stock.reload}
              empty={
                !stock.loading && !stock.error && !stock.items.length
                  ? 'Aucun article disponible pour cette recherche.'
                  : undefined
              }
            />
            {stock.items
              .filter(
                (item) =>
                  item.origin !== 'consignment' &&
                  !outgoing.some((line) => line.itemId === item._id),
              )
              .map((item) => (
                <StockItemCard
                  key={item._id}
                  item={item}
                  available={
                    item.origin === 'supplier' ? (item.quantity ?? 0) : item.quantity === 0 ? 0 : 1
                  }
                >
                  <Button
                    isIconOnly
                    variant="secondary"
                    accessibilityLabel={`Ajouter ${item.name} à l’échange`}
                    isDisabled={outgoing.length >= 100 || item.quantity === 0}
                    onPress={() => {
                      setOutgoing((rows) => [
                        ...rows,
                        {
                          ...emptyExchangeLine(),
                          key: Crypto.randomUUID(),
                          stockItem: item,
                          itemId: item._id,
                          name: item.name,
                          productType: item.productType ?? 'card',
                          series: item.series ?? '',
                          identifier: item.identifier ?? '',
                          catalogueImageUrl: item.catalogueImageUrl,
                          unitPriceCents: item.askingPriceCents ?? undefined,
                          value:
                            item.askingPriceCents == null ? '' : moneyDraft(item.askingPriceCents),
                        },
                      ]);
                      setEditingOutgoing(outgoing.length);
                    }}
                  >
                    <Plus size={20} color={colors.primary} />
                  </Button>
                </StockItemCard>
              ))}
            <Pagination data={stock} />
          </View>
          <View style={[panel, { display: step === 2 ? 'flex' : 'none' }]}>
            {heading('Je reçois · nouveaux articles')}
            {incoming.length === 0 && (
              <Text style={{ color: colors.muted }}>
                Ajoutez les cartes ou produits scellés apportés par le client.
              </Text>
            )}
            {incoming.map((line, index) => (
              <RecordCard
                key={line.key}
                leading={lineImage(line)}
                title={line.name || 'Article à compléter'}
                description={`${line.quantity} × ${line.productType === 'sealed' ? 'Scellé' : line.productType === 'other' ? 'Autre' : 'Carte'} · ${[line.series, line.identifier].filter(Boolean).join(' · ')}`}
                value={
                  line.estimate
                    ? `${tradeDisplay(incoming, index)} €`
                    : line.value
                      ? `${line.value} €`
                      : 'Valeur à compléter'
                }
                onPress={() => setEditingIncoming(index)}
              />
            ))}
            <ProductPicker
              scanner={
                <Button
                  isIconOnly
                  accessibilityLabel="Scanner une carte"
                  onPress={openScanner}
                  style={{ width: 48, height: 48 }}
                >
                  <ScanLine size={22} color={colors.onPrimary} />
                </Button>
              }
              disabled={incoming.length >= 100}
              onSelect={(product) => {
                if (incoming.length >= 100) return;
                setIncoming((rows) => [
                  ...rows,
                  {
                    ...emptyExchangeLine(),
                    key: Crypto.randomUUID(),
                    name: product.name,
                    series: product.series,
                    identifier: product.number,
                    productType: product.productType,
                    tcg: product.tcg,
                    language: product.language as BusinessLanguage | undefined,
                    catalogueReference: product.reference,
                    catalogueImageUrl: product.image,
                  },
                ]);
                setEditingIncoming(incoming.length);
              }}
            />
          </View>
          <View style={[panel, { display: step === 3 ? 'flex' : 'none' }]}>
            {heading('Complément de paiement')}
            <Text style={text}>
              Je donne : {givenValue === null ? 'Valeurs à compléter' : money(givenValue)} · Je
              reçois : {receivedValue === null ? 'Valeurs à compléter' : money(receivedValue)}
            </Text>
            {givenValue !== null && receivedValue !== null && (
              <Text style={text}>
                {givenValue === receivedValue
                  ? 'Les paniers sont équilibrés, aucun complément nécessaire.'
                  : `Complément attendu : ${money(Math.abs(givenValue - receivedValue))} ${givenValue > receivedValue ? 'à recevoir' : 'à verser'}.`}
              </Text>
            )}
            {(['none', 'received', 'paid'] as const).map((d) => (
              <Button
                key={d}
                variant={direction === d ? 'primary' : 'secondary'}
                onPress={() => {
                  setPaymentEdited(true);
                  setDirection(d);
                }}
              >
                <Button.Label>
                  {d === 'none'
                    ? 'Aucun complément'
                    : d === 'received'
                      ? 'Je reçois de l’argent'
                      : 'Je verse de l’argent'}
                </Button.Label>
              </Button>
            ))}
            {direction !== 'none' && (
              <>
                <Field
                  label="Espèces (€)"
                  keyboardType="decimal-pad"
                  value={cash}
                  onChangeText={(value) => {
                    setPaymentEdited(true);
                    setCash(value);
                  }}
                />
                <Field
                  label="Virement (€)"
                  keyboardType="decimal-pad"
                  value={bank}
                  onChangeText={(value) => {
                    setPaymentEdited(true);
                    setBank(value);
                  }}
                />
              </>
            )}
            {paymentGap !== null && paymentGap !== 0 && (
              <Text accessibilityRole="alert" style={[text, { fontWeight: '700' }]}>
                Écart restant : {money(Math.abs(paymentGap))} — ajustez le complément ou les valeurs
                de trade.
              </Text>
            )}
            {paymentEdited && (
              <Button variant="secondary" onPress={() => setPaymentEdited(false)}>
                <Button.Label>Reprendre le complément attendu</Button.Label>
              </Button>
            )}
            <Text style={text}>
              Les montants saisis seront enregistrés comme effectivement payés ou reçus à la
              validation.
            </Text>
          </View>
        </View>
      )}
      <ProductEditorSheet
        visible={editingOutgoing !== null && !review && !pending}
        title="Article donné"
        onClose={() => setEditingOutgoing(null)}
      >
        {lines('outgoing')}
      </ProductEditorSheet>
      <ProductEditorSheet
        visible={editingIncoming !== null && !review && !pending}
        title="Article reçu"
        onClose={() => setEditingIncoming(null)}
      >
        {lines('incoming')}
      </ProductEditorSheet>

      {(review || pending) && (
        <View style={panel}>
          {heading('Vérifier l’échange')}
          {pending ? summary(pending) : review && summary(review)}
          <Text style={text}>
            Le coût réel, ajusté du complément, est transmis aux articles reçus. Vos coûts et prix
            de revente restent absents du bordereau client.
          </Text>
          {!frozen && action('Modifier', () => setReview(null))}
        </View>
      )}
      {attempt?.state === 'unknown' && (
        <Text style={text}>
          Confirmation non reçue. Reprenez le même échange pour éviter un doublon.
        </Text>
      )}
      {!review && !pending && step > 0 && action('Précédent', () => goToStep(step - 1), frozen)}
      {attempt?.state === 'rejected' ? (
        action('Corriger les informations', () => void release())
      ) : (
        <Button
          isDisabled={busy || !ready}
          onPress={() => {
            if (review || attempt) void submit();
            else if (step < 3) {
              setError('');
              if (
                step === 0 &&
                (!sellerId ||
                  (companyClient &&
                    (!representative.name.trim() || !representative.capacity.trim())))
              ) {
                setError('Sélectionnez un client et complétez son représentant si nécessaire.');
                return;
              }
              if (step === 1 && !outgoing.length) {
                setError('Ajoutez au moins un article à donner.');
                return;
              }
              if (step === 2 && !incoming.length) {
                setError('Ajoutez au moins un article reçu.');
                return;
              }
              goToStep(step + 1);
            } else prepare();
          }}
        >
          <Button.Label>
            {busy
              ? 'Enregistrement…'
              : attempt
                ? 'Reprendre le même échange'
                : review
                  ? 'Valider l’échange'
                  : step < 3
                    ? 'Continuer'
                    : 'Vérifier l’échange'}
          </Button.Label>
        </Button>
      )}
      <View style={panel}>
        {heading('Historique des échanges')}
        <LoadState loading={history.loading} error={history.error} retry={history.reload} />
        {history.data?.items.map((row) => (
          <Button key={row._id} variant="secondary" onPress={() => setId(row._id)}>
            <Button.Label>
              {row.signedReceiptId ? 'Signé' : 'À signer'} · {formatShopDate(row.occurredAt)} ·{' '}
              {row.client.name}
            </Button.Label>
          </Button>
        ))}
        {action('Précédent', () => setCursors((c) => c.slice(0, -1)), !cursors.length)}
        {action(
          'Suivant',
          () => {
            const cursor = history.data?.nextCursor;
            if (cursor) setCursors((c) => [...c, cursor]);
          },
          !history.data?.nextCursor,
        )}
      </View>
    </ScreenLayout>
  );
}
function RepresentativeEditor({ exchange, onSaved }: { exchange: Exchange; onSaved: () => void }) {
  const [value, setValue] = useState(exchange.representative ?? { name: '', capacity: '' });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!exchange.client.vatNumber || exchange.signedReceiptId) return null;
  return (
    <View style={{ gap: 10 }}>
      <Field
        label="Nom et prénom du représentant"
        value={value.name}
        maxLength={200}
        onChangeText={(name) => setValue((v) => ({ ...v, name }))}
      />
      <Field
        label="Fonction dans la société"
        value={value.capacity}
        maxLength={200}
        onChangeText={(capacity) => setValue((v) => ({ ...v, capacity }))}
      />
      <LoadState error={error} />
      <Button
        variant="secondary"
        isDisabled={busy || !value.name.trim() || !value.capacity.trim()}
        onPress={async () => {
          setBusy(true);
          setError('');
          try {
            await request(
              `/exchanges/${encodeURIComponent(exchange._id)}/representative`,
              value,
              'PATCH',
            );
            onSaved();
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Modification impossible.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <Button.Label>Enregistrer le représentant</Button.Label>
      </Button>
    </View>
  );
}
