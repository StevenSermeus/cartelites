import {
  euroDenominations,
  cashCountFromInputs,
  cashCountInputs,
  cashCountTotal,
} from '../../../../packages/domain/src/cashCount';
import { useCallback, useState, type ReactNode } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Pressable, Text, View } from 'react-native';
import {
  type CashbookDay,
  type CashbookPurchase,
  moneyInput,
  moneyDraft,
  cashbookTotals,
} from '../../../../packages/domain/src/cashbook';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { FormField } from '../components/forms/FormField';
import { LoadState } from '../components/workspace/LoadState';
import { DateField } from '../features/shared/DateField';
import { useResource } from '../hooks/useResource';
import { request } from '../data/apiRepository';
import { shopDay } from '../data/shopCalendar';
import { formatShopMoney, shopTimezone } from '../theme/shopFormatting';
import { usePalette } from '../theme/usePalette';
const money = (n: number) => formatShopMoney(n / 100);
function Action({
  title,
  onPress,
  disabled = false,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const c = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 12,
        padding: 14,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: c.primary, fontWeight: '600' }}>{title}</Text>
    </Pressable>
  );
}
function Panel({ children }: { children: ReactNode }) {
  const c = usePalette();
  return (
    <View
      style={{
        padding: 16,
        gap: 12,
        borderWidth: 1,
        borderRadius: 16,
        borderColor: c.border,
        backgroundColor: c.surface,
      }}
    >
      {children}
    </View>
  );
}
export function CashbookPage() {
  const colors = usePalette();
  const [day, setDay] = useState(() => shopDay());
  const r = useResource<CashbookDay>(`/cashbook?day=${day}`);
  useFocusEffect(
    useCallback(() => {
      r.reload();
    }, [r.reload]),
  );
  return (
    <ScreenLayout>
      <DateField label="Journée" value={day} onChange={setDay} />
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>
        Dates de paiement · {shopTimezone()}. Banque = virements enregistrés. Les ventes annulées
        sont exclues.
      </Text>
      <Action title="Actualiser" onPress={r.reload} />
      <LoadState loading={r.loading} error={r.error} retry={r.reload} />
      {r.data && (
        <Content key={`${day}:${r.data.settings?.revision ?? 0}`} data={r.data} reload={r.reload} />
      )}
    </ScreenLayout>
  );
}
function Content({ data: d, reload }: { data: CashbookDay; reload: () => void }) {
  const colors = usePalette();
  return (
    <>
      <Panel>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Espèces attendues :{' '}
          {d.expectedCashCents === null
            ? 'Renseignez le fond de caisse'
            : money(d.expectedCashCents)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Ventes encaissées — espèces : {money(d.salesCashCents)} · banque :{' '}
          {money(d.salesBankCents)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Rachats payés — espèces : {money(d.purchasesCashCents)} · banque :{' '}
          {money(d.purchasesBankCents)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Échanges reçus — espèces : {money(d.exchangesCashReceivedCents ?? 0)} · banque : {money(d.exchangesBankReceivedCents ?? 0)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Échanges versés — espèces : {money(d.exchangesCashPaidCents ?? 0)} · banque : {money(d.exchangesBankPaidCents ?? 0)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Net espèces : {money(d.cashNetCents)} · net banque : {money(d.bankNetCents)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Écart (compté − attendu) : {d.differenceCents === null ? '—' : money(d.differenceCents)}
        </Text>
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          {d.pendingSales} vente(s) du jour à encaisser, exclue(s) du solde.
        </Text>
        {(d.unknownSales > 0 || d.incompletePurchases > 0) && (
          <Text style={{ color: colors.foreground, lineHeight: 22 }}>
            Solde à vérifier : {d.unknownSales} vente(s) sans paiement renseigné et{' '}
            {d.incompletePurchases} rachat(s) à renseigner ou à revoir. Les paiements inconnus ne
            sont pas inclus.
          </Text>
        )}
      </Panel>
      <DayForm data={d} reload={reload} />
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>
        Paiements des rachats : dossiers actifs du jour et paiements du jour. Pour régler un ancien
        rachat, ouvrez sa journée et indiquez la date réelle du paiement.
      </Text>
      {!d.purchases.length && (
        <Text style={{ color: colors.foreground, lineHeight: 22 }}>
          Aucun rachat pour cette journée.
        </Text>
      )}
      {d.purchases.map((p) => (
        <PurchaseForm key={`${p.id}:${JSON.stringify(p.payment)}`} purchase={p} reload={reload} />
      ))}
    </>
  );
}
function DayForm({ data, reload }: { data: CashbookDay; reload: () => void }) {
  const colors = usePalette();
  const s = data.settings;
  const [opening, setOpening] = useState(s ? moneyDraft(s.openingCents) : '');
  const [added, setAdded] = useState(moneyDraft(s?.addedCents ?? 0));
  const [removed, setRemoved] = useState(moneyDraft(s?.removedCents ?? 0));
  const [counted, setCounted] = useState(s?.countedCents == null ? '' : moneyDraft(s.countedCents));
  const [useCounts, setUseCounts] = useState(s?.cashCount != null);
  const [counts, setCounts] = useState(() => cashCountInputs(s?.cashCount));
  let countError = '',
    countTotal: number | null = null;
  try {
    countTotal = cashCountTotal(cashCountFromInputs(counts));
  } catch {
    countError = 'Indiquez des quantités entières positives ou nulles, sans montant excessif.';
  }
  let previewDifference: number | null = null;
  try {
    previewDifference = cashbookTotals(
      data.salesCashCents + (data.exchangesCashReceivedCents ?? 0),
      data.salesBankCents + (data.exchangesBankReceivedCents ?? 0),
      data.purchasesCashCents + (data.exchangesCashPaidCents ?? 0),
      data.purchasesBankCents + (data.exchangesBankPaidCents ?? 0),
      {
        openingCents: moneyInput(opening),
        addedCents: moneyInput(added),
        removedCents: moneyInput(removed),
        countedCents: useCounts ? countTotal : counted.trim() ? moneyInput(counted) : null,
        revision: 0,
      },
    ).differenceCents;
  } catch {}

  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save() {
    setBusy(true);
    setError('');
    try {
      if (useCounts && countError) throw Error(countError);
      await request('/cashbook/day', {
        day: data.day,
        openingCents: moneyInput(opening),
        addedCents: moneyInput(added),
        removedCents: moneyInput(removed),
        countedCents: useCounts ? countTotal : counted.trim() ? moneyInput(counted) : null,
        cashCount: useCounts ? cashCountFromInputs(counts) : null,
        revision: s?.revision ?? 0,
      });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>Fond de caisse et comptage</Text>
      <FormField
        label="Espèces au début (€)"
        keyboardType="decimal-pad"
        value={opening}
        onChangeText={setOpening}
        editable={!busy}
      />
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>
        Autres mouvements : apport, retrait bancaire, remboursement ou reversement à un déposant.
        Indiquez les totaux du jour, sans ressaisir les ventes et rachats déjà comptés.
      </Text>
      <FormField
        label="Autres entrées d’espèces (€)"
        keyboardType="decimal-pad"
        value={added}
        onChangeText={setAdded}
        editable={!busy}
      />
      <FormField
        label="Autres sorties d’espèces (€)"
        keyboardType="decimal-pad"
        value={removed}
        onChangeText={setRemoved}
        editable={!busy}
      />
      <Text style={{ color: colors.foreground }}>
        Un apport personnel se saisit dans « Autres entrées » et augmente les espèces attendues.
      </Text>
      <Action
        title={useCounts ? 'Saisir uniquement le total' : 'Compter par billets et pièces'}
        disabled={busy}
        onPress={() => {
          if (useCounts && countTotal !== null) setCounted(moneyDraft(countTotal));
          setUseCounts(!useCounts);
        }}
      />
      {useCounts ? (
        <View style={{ gap: 12 }}>
          <Text style={{ color: colors.foreground }}>
            Nombre de chaque coupure. Une case vide vaut zéro. Le détail sera sauvegardé avec la
            journée.
          </Text>
          {[
            { title: 'Billets', values: euroDenominations.filter((n) => n >= 500) },
            { title: 'Pièces', values: euroDenominations.filter((n) => n < 500) },
          ].map((group) => (
            <View key={group.title} style={{ gap: 8 }}>
              <Text
                accessibilityRole="header"
                style={{ color: colors.foreground, fontWeight: '700' }}
              >
                {group.title}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {group.values.map((n) => (
                  <View key={n} style={{ width: '46%' }}>
                    <FormField
                      label={`${n >= 500 ? 'Billets' : 'Pièces'} de ${money(n)}`}
                      keyboardType="number-pad"
                      value={counts[n] ?? ''}
                      placeholder="0"
                      editable={!busy}
                      onChangeText={(value) =>
                        setCounts((previous) => ({ ...previous, [n]: value }))
                      }
                    />
                  </View>
                ))}
              </View>
            </View>
          ))}
          <Text style={{ color: colors.foreground }}>
            {countError || `Total compté : ${money(countTotal!)}`}
          </Text>
        </View>
      ) : (
        <FormField
          label="Espèces comptées (€), facultatif"
          keyboardType="decimal-pad"
          value={counted}
          onChangeText={setCounted}
          editable={!busy}
        />
      )}
      {previewDifference !== null && (
        <Text style={{ color: colors.foreground }}>
          Écart après enregistrement : {money(previewDifference)}
        </Text>
      )}
      {error ? <Text style={{ color: colors.foreground, lineHeight: 22 }}>{error}</Text> : null}
      <Action
        title={busy ? 'Enregistrement…' : 'Enregistrer la caisse'}
        onPress={save}
        disabled={busy || (useCounts && !!countError)}
      />
    </Panel>
  );
}
function PurchaseForm({ purchase: p, reload }: { purchase: CashbookPurchase; reload: () => void }) {
  const colors = usePalette();
  const [day, setDay] = useState(p.payment?.day ?? p.day),
    [cash, setCash] = useState(p.payment ? moneyDraft(p.payment.cashCents) : '');
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  let bank: number | null = null;
  try {
    const n = moneyInput(cash);
    if (p.totalCents !== null && n <= p.totalCents) bank = p.totalCents - n;
  } catch {}
  async function save() {
    setBusy(true);
    setError('');
    try {
      if (bank === null)
        throw Error('Indiquez les espèces payées, entre zéro et le total du rachat.');
      await request('/cashbook/purchase', {
        purchaseId: p.id,
        revision: p.payment?.revision ?? 0,
        expectedTotalCents: p.totalCents,
        day,
        cashCents: moneyInput(cash),
        bankCents: bank,
      });
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel>
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>
        {p.reference || 'Rachat'} · {p.totalCents === null ? 'Coût inconnu' : money(p.totalCents)}
      </Text>
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>
        {p.needsReview
          ? 'Montant modifié : paiement à revoir.'
          : p.payment
            ? `Paiement renseigné le ${p.payment.day}`
            : 'Paiement non renseigné — exclu des totaux.'}
      </Text>
      <DateField label="Date du paiement" value={day} onChange={setDay} disabled={busy} />
      <FormField
        label="Espèces payées (€)"
        keyboardType="decimal-pad"
        value={cash}
        onChangeText={setCash}
        editable={!busy && p.totalCents !== null}
      />
      <Text style={{ color: colors.foreground, lineHeight: 22 }}>
        Banque : {bank === null ? '—' : money(bank)}
      </Text>
      <Action
        title="Tout en espèces"
        onPress={() => setCash(moneyDraft(p.totalCents!))}
        disabled={busy || p.totalCents === null}
      />
      <Action
        title="Tout en banque"
        onPress={() => setCash('0')}
        disabled={busy || p.totalCents === null}
      />
      {error ? <Text style={{ color: colors.foreground, lineHeight: 22 }}>{error}</Text> : null}
      <Action
        title={busy ? 'Enregistrement…' : 'Enregistrer le paiement'}
        onPress={save}
        disabled={busy || bank === null}
      />
    </Panel>
  );
}
