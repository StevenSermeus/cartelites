import { ReceiptSigning } from '../features/documents/ReceiptSigning';
import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import * as Crypto from 'expo-crypto';
import { useRoute, type RouteProp, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import {
  exchangeLinePayload,
  emptyExchangeLine,
  exchangeTotals,
  type Exchange,
  type ExchangeDraftLine,
  type ExchangeLine,
} from '../../../../packages/domain/src/exchange';
import { moneyInput, moneyDraft } from '../../../../packages/domain/src/cashbook';
import {
  request,
  recoverFinancialAttempt,
  finishFinancialAttempt,
  sharePdfFile,
  type Item,
} from '../data/apiRepository';
import { submittedAttempts } from '../data/purchaseAttemptStorage';
import type { SubmittedAttempt } from '../data/submittedAttempt';
import { captureAccountScope } from '../auth/session';
import { useResource } from '../hooks/useResource';
import { usePagedData } from '../data/usePagedData';
import { ClientPicker } from '../features/shared/ClientPicker';
import { Field } from '../features/shared/Field';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { Pagination } from '../features/shared/Pagination';
import { usePalette } from '../theme/usePalette';
import { formatShopMoney, formatShopDate } from '../theme/shopFormatting';
const money = (cents: number) => formatShopMoney(cents / 100);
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
  const [representative, setRepresentative] = useState({ name: '', capacity: '' });
  const [companyClient, setCompanyClient] = useState(false);
  const [sellerId, setSellerId] = useState(''),
    [search, setSearch] = useState('');
  const [outgoing, setOutgoing] = useState<ExchangeDraftLine[]>([]),
    [incoming, setIncoming] = useState([emptyExchangeLine()]);
  const [direction, setDirection] = useState<Exchange['direction']>('none');
  const [cash, setCash] = useState('0.00'),
    [bank, setBank] = useState('0.00');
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
    `/exchanges?size=20${cursors.length ? `&cursor=${encodeURIComponent(cursors.at(-1)!)}` : ''}`,
  );
  const detail = useResource<Exchange>(id ? `/exchanges/${encodeURIComponent(id)}` : null);
  const frozen = busy || !!attempt || !ready;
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
            setIncoming([emptyExchangeLine()]);
            setSellerId('');
            setDirection('none');
            setCash('0.00');
            setBank('0.00');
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
  }, []);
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
        outgoing: outgoing.map(exchangeLinePayload),
        incoming: incoming.map(exchangeLinePayload),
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
      setIncoming([emptyExchangeLine()]);
      setDirection('none');
      setCash('0.00');
      setBank('0.00');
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
      rows.map((l, i) => (i === index ? { ...l, [field]: value } : l)),
    );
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
  const lines = (side: 'outgoing' | 'incoming') =>
    (side === 'outgoing' ? outgoing : incoming).map((line, index) => (
      <View key={index} style={panel}>
        {side === 'outgoing' ? (
          heading(line.name)
        ) : (
          <>
            <Field
              label="Article reçu"
              value={line.name}
              onChangeText={(v) => update(side, index, 'name', v)}
            />
            <View style={{ gap: 6 }}>
              {(['card', 'sealed', 'other'] as const).map((type) => (
                <Button
                  key={type}
                  variant={line.productType === type ? 'primary' : 'secondary'}
                  onPress={() => update(side, index, 'productType', type)}
                >
                  <Button.Label>
                    {type === 'card' ? 'Carte' : type === 'sealed' ? 'Scellé' : 'Autre'}
                  </Button.Label>
                </Button>
              ))}
            </View>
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
          value={line.estimate ? tradeDisplay(line) : line.value}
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
                {line.vatRegime === 'margin' ? 'TVA : régime de la marge' : 'TVA : sur prix total'}{' '}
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
        {action('Retirer', () =>
          (side === 'outgoing' ? setOutgoing : setIncoming)((rows) =>
            rows.filter((_, i) => i !== index),
          ),
        )}
      </View>
    ));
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
            <View key={index}>
              <Text style={text}>
                {line.quantity} × {line.name} · Trade : {money(line.valueCents)}
              </Text>
              {line.costCents !== undefined && (
                <Text style={text}>
                  Coût réel du lot : {money(line.costCents)}
                  {line.askingPriceCents !== undefined
                    ? ` · Vente prévue / unité : ${money(line.askingPriceCents)}`
                    : ''}
                </Text>
              )}
              {line.itemId &&
                action('Fiche stock', () =>
                  navigation.navigate('StockDetail', { id: line.itemId! }),
                )}
              {line.sourceExchangeId &&
                action('Échange précédent', () => setId(line.sourceExchangeId!))}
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
    <ScreenLayout>
      <PageHeading
        title="Échanges"
        description="Un client, deux paniers et un éventuel complément."
      />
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
                  onSigned={() => {detail.reload();history.reload();}}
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
      {!pending && (
        <View
          pointerEvents={frozen || review ? 'none' : 'auto'}
          accessibilityElementsHidden={!!review}
          style={{ gap: 16, opacity: frozen || review ? 0.7 : 1 }}
        >
          <View style={panel}>
            {heading('1. Client obligatoire')}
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
          <View style={panel}>
            {heading('2. Je donne · stock')}
            <Field label="Rechercher dans le stock" value={search} onChangeText={setSearch} />
            {stock.items
              .filter(
                (i) => i.origin !== 'consignment' && !outgoing.some((l) => l.itemId === i._id),
              )
              .map((item) => (
                <Button
                  key={item._id}
                  variant="secondary"
                  onPress={() =>
                    setOutgoing((rows) => [
                      ...rows,
                      {
                        ...emptyExchangeLine(),
                        itemId: item._id,
                        name: item.name,
                        productType: item.productType ?? 'card',
                        series: item.series ?? '',
                        identifier: item.identifier ?? '',
                        value:
                          item.askingPriceCents == null ? '' : moneyDraft(item.askingPriceCents),
                      },
                    ])
                  }
                >
                  <Button.Label>
                    {item.name} · {item.identifier} · Ajouter
                  </Button.Label>
                </Button>
              ))}
            <Pagination data={stock} />
            {lines('outgoing')}
          </View>
          <View style={panel}>
            {heading('3. Je reçois · nouveaux articles')}
            {lines('incoming')}
            {action(
              'Ajouter un article reçu',
              () => setIncoming((rows) => [...rows, emptyExchangeLine()]),
              incoming.length >= 100,
            )}
          </View>
          <View style={panel}>
            {heading('4. Complément de paiement')}
            {(['none', 'received', 'paid'] as const).map((d) => (
              <Button
                key={d}
                variant={direction === d ? 'primary' : 'secondary'}
                onPress={() => setDirection(d)}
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
                  onChangeText={setCash}
                />
                <Field
                  label="Virement (€)"
                  keyboardType="decimal-pad"
                  value={bank}
                  onChangeText={setBank}
                />
              </>
            )}
            <Text style={text}>
              Les montants saisis seront enregistrés comme effectivement payés ou reçus à la
              validation.
            </Text>
          </View>
        </View>
      )}
      {(review || pending) && (
        <View style={panel}>
          {heading('Vérifier l’échange')}
          {summary(pending ?? review!)}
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
      {attempt?.state === 'rejected' ? (
        action('Corriger les informations', () => void release())
      ) : (
        <Button
          isDisabled={busy || !ready}
          onPress={() => (review || attempt ? void submit() : prepare())}
        >
          <Button.Label>
            {busy
              ? 'Enregistrement…'
              : attempt
                ? 'Reprendre le même échange'
                : review
                  ? 'Valider l’échange'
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
          () => setCursors((c) => [...c, history.data!.nextCursor!]),
          !history.data?.nextCursor,
        )}
      </View>
    </ScreenLayout>
  );
}
function tradeDisplay(line: ExchangeDraftLine) {
  try {
    return moneyDraft(exchangeLinePayload(line).valueCents);
  } catch {
    return '';
  }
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
