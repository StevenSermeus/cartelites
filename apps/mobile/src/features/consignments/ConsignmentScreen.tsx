import {
  manualCatalogLanguages,
  catalogLanguageName,
} from '../../../../../packages/domain/src/localCatalog';
import type { BusinessLanguage } from '../../../../../packages/domain/src/scannerLanguages';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { AttachmentTile } from '../shared/AttachmentTile';
import { assertCatalogueBusinessLanguage, type CatalogueReference } from '@tcg-marge/domain';
import { useIsFocused } from '@react-navigation/native';
import { usePhotoScanner } from '../scanner/ScannerProvider';
import { ConsignmentTerms } from './ConsignmentTerms';
import { SelectionField } from '../../components/forms/SelectionField';
import { FormSection } from '../../components/forms/FormSection';
import { GradeField } from '../../components/forms/GradeField';
import { SeriesField } from '../shared/SeriesField';
import { creationBackTarget } from '../../navigation/creationBack';
import { MotionModal as Modal } from '../shared/MotionModal';
import { captureAccountScope, getSessionScope } from '../../auth/session';
import { shopDay, shopDayTimestamp } from '../../data/shopCalendar';
import { NativeDetail } from '../../components/workspace/NativeDetail';
import { DateField } from '../shared/DateField';
import {
  formatShopDate,
  formatShopMoney,
  shopCurrency,
  shopTimezone,
} from '../../theme/shopFormatting';
import { GradingCompanyPicker } from '../purchases/PurchaseEditor';
import { PageTransition } from '../shared/PageTransition';
import { useTheme, type ThemeColors } from '../../theme/useFeatureTheme';
import { ConsignmentDocuments } from './ConsignmentDocuments';
import { ReceiptSigning } from '../documents/ReceiptSigning';
import * as Crypto from 'expo-crypto';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BackdropSafeArea } from '../../components/workspace/BackdropSafeArea';
import { SheetHeader } from '../../components/flow/SheetHeader';
import { StepProgress } from '../../components/flow/StepProgress';
import { FlowFooter } from '../../components/flow/FlowFooter';
import { PercentChips } from '../../components/flow/PercentChips';
import { ResultCard } from '../../components/flow/ResultCard';
import { PageHeading, SectionTitle } from '../../components/workspace/PageHeading';
import { RecordCard } from '../../components/workspace/RecordCard';
import { SegmentedControl } from '../../components/workspace/SegmentedControl';

import { ClientPicker } from '../shared/ClientPicker';
import { Field } from '../shared/Field';
import { Pagination } from '../shared/Pagination';
import { AttachmentPreview } from '../shared/AttachmentPreview';
import { pickAttachment } from '../../data/pickAttachment';
import { usePagedData } from '../../data/usePagedData';
import {
  type AttachmentFile,
  type Consignment,
  type ConsignmentBalance,
  type ConsignmentEntry,
  type ConsignmentPayment,
  createConsignment,
  finishFinancialAttempt,
  uploadCurrentFinancialFiles,
  type Item,
  listConsignmentBalances,
  listConsignments,
  readRecord,
  openAttachment,
  recordConsignmentPayment,
  returnConsignmentItem,
  type Seller,
  shareConsignmentReceipt,
  updateConsignmentTerms,
  uploadItemAttachment,
} from '../../data/apiRepository';

const money = (cents: number) => formatShopMoney(cents / 100);
const today = shopDay;
function draftDateLabel(value: string) {
  const timestamp = shopDayTimestamp(value);
  return timestamp === undefined ? 'Date à compléter' : formatShopDate(timestamp);
}
function dateValue(value: string) {
  const result = shopDayTimestamp(value);
  if (result === undefined)
    throw new Error('Cette date est invalide dans le fuseau horaire de la boutique.');
  return result;
}
function amount(value: string, label: string, max = Number.MAX_SAFE_INTEGER) {
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value.trim()))
    throw new Error(`${label} invalide (deux décimales maximum).`);
  const cents = Math.round(Number(value.trim().replace(',', '.')) * 100);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > max)
    throw new Error(`${label} invalide.`);
  return cents;
}
type Draft = {
  catalogueReference?: CatalogueReference;
  catalogueImageUrl?: string;
  key: string;
  name: string;
  productType: 'card' | 'sealed' | 'other';
  description: string;
  series: string;
  identifier: string;
  language: '' | BusinessLanguage;
  tcg: '' | 'pokemon' | 'riftbound' | 'other';
  condition: '' | NonNullable<ConsignmentEntry['condition']>;
  gradingCompany: '' | NonNullable<ConsignmentEntry['gradingCompany']>;
  gradingGrade: string;
  gradingCertificate: string;
  price: string;
  commission: string;
  photo: AttachmentFile | null;
};
const fresh = (): Draft => ({
  key: Crypto.randomUUID(),
  name: '',
  productType: 'sealed',
  description: '',
  series: '',
  identifier: '',
  language: '',
  tcg: '',
  condition: '',
  gradingCompany: '',
  gradingGrade: '',
  gradingCertificate: '',
  price: '',
  commission: '30',
  photo: null,
});
function Button({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  const { colors, dark } = useTheme();
  const styles = createStyles(colors);

  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        secondary && {
          backgroundColor: colors.surface,
          borderWidth: 1,
          borderColor: colors.border,
        },
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, secondary && { color: colors.accent }]}>{label}</Text>
    </Pressable>
  );
}
function Choices<T extends string>({
  values,
  value,
  onChange,
}: {
  values: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { colors, dark } = useTheme();
  const styles = createStyles(colors);

  return (
    <View style={styles.row}>
      {values.map(([id, label]) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityState={{ selected: id === value }}
          onPress={() => onChange(id)}
          style={[styles.chip, id === value && styles.selected]}
        >
          <Text style={[{ color: colors.text }, styles.chipText]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function ConsignmentScreen({
  active,
  sellers,
  refreshStock,
  onCreateClient,
  onFilterControlChange,
  resetVersion = 0,
  openId,
  openVersion,
  initialTab = 'history',
}: {
  active: boolean;
  resetVersion?: number;
  openId?: string;
  openVersion?: number;
  initialTab?: 'history' | 'new' | 'payments';
  onFilterControlChange?: (control: { open: () => void; count: number } | null) => void;
  sellers: Seller[];
  refreshStock: () => Promise<void>;
  onCreateClient: () => void;
}) {
  const { colors, dark } = useTheme();
  const styles = createStyles(colors);

  const [focusedDeposit, setFocusedDeposit] = useState<string | null>(null);
  const [depositSnapshot, setDepositSnapshot] = useState<Consignment | null>(null);
  const [editingDraft, setEditingDraft] = useState<string | null>(null);
  const [expandedArticle, setExpandedArticle] = useState<string | null>(null);
  const [dossierError, setDossierError] = useState('');
  const [depositorBalance, setDepositorBalance] = useState<ConsignmentBalance | null>(null);
  const [balanceError, setBalanceError] = useState('');
  const [documentsOpen, setDocumentsOpen] = useState(false);
  const [dossierLoading, setDossierLoading] = useState(false);
  const creationScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [tab, setTab] = useState<'history' | 'new' | 'payments'>(initialTab);
  useEffect(() => {
    if (openId) {
      setTab('history');
      setDepositSnapshot(null);
      setFocusedDeposit(openId);
    }
  }, [openId, openVersion]);
  const [deposits, setDeposits] = useState<Consignment[]>([]);
  const [balances, setBalances] = useState<ConsignmentBalance[]>([]);
  const [payments, setPayments] = useState<ConsignmentPayment[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [search, setSearch] = useState('');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [due, setDue] = useState('');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [contractTerms, setContractTerms] = useState('');
  const [contractVersion, setContractVersion] = useState('1');
  const [rows, setRows] = useState<Draft[]>(() => [fresh()]);
  const scannerOriginFocused = useIsFocused();
  const scanDraftId = useRef(Crypto.randomUUID());
  const openCardScanner = usePhotoScanner(
    'deposit',
    `${scanDraftId.current}:${resetVersion}`,
    (selections) => {
      if (busy) return false;
      const added = selections.map(({ recognition }) => ({
        ...fresh(),
        productType: 'card' as const,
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
                : undefined,
            }
          : {}),
      }));
      setRows((previous) => [...previous, ...added]);
      if (added[0]) setEditingDraft(added[0].key);
      return true;
    },
  );
  const [editing, setEditing] = useState<Item | null>(null);
  const [termPrice, setTermPrice] = useState('');
  const [termRate, setTermRate] = useState('');
  const [authorization, setAuthorization] = useState('');
  const [paymentSeller, setPaymentSeller] = useState('');
  const [paymentSearch, setPaymentSearch] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'due' | 'settled' | 'regularization' | 'all'>(
    'due',
  );
  useEffect(() => {
    onFilterControlChange?.(
      active && tab !== 'new' && !focusedDeposit
        ? {
            open: () => setFilterPanelOpen(true),
            count: tab === 'payments' && balanceFilter !== 'all' ? 1 : 0,
          }
        : null,
    );
    return () => onFilterControlChange?.(null);
  }, [active, tab, focusedDeposit, balanceFilter, onFilterControlChange]);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(today);
  const [paymentMethod, setPaymentMethod] = useState('Virement');
  const [paymentReference, setPaymentReference] = useState('');
  // Retain request keys for an unchanged retry after a lost response.
  const attempts = useRef(new Map<string, string>());
  const running = useRef(false);
  const [revision, setRevision] = useState(0);
  const [step, setStep] = useState(0);
  const previousReset = useRef(resetVersion);
  useEffect(() => {
    if (previousReset.current === resetVersion) return;
    previousReset.current = resetVersion;
    setTab('history');
    setFocusedDeposit(null);
    setExpandedArticle(null);
    setFilterPanelOpen(false);
    setDocumentsOpen(false);
    setEditing(null);
    setEditingDraft(null);
    creationScroll.current?.scrollTo({ y: 0, animated: false });
  }, [resetVersion]);
  const historyData = usePagedData<Consignment>(
    '/consignments',
    { search },
    active && tab === 'history',
    revision,
  );
  const balancesData = usePagedData<ConsignmentBalance>(
    '/consignments/balances',
    { search: paymentSearch, status: balanceFilter },
    active && tab === 'payments',
    revision,
  );
  const paymentsData = usePagedData<ConsignmentPayment>(
    '/consignments/payments',
    {},
    active && tab === 'payments',
    revision,
  );
  useEffect(() => {
    setDeposits(historyData.items);
    setDepositSnapshot(
      (previous) => historyData.items.find((d) => d._id === focusedDeposit) ?? previous,
    );
  }, [historyData.items, focusedDeposit]);
  useEffect(() => {
    if (!focusedDeposit) return;
    let current = true;
    setDossierLoading(true);
    setDossierError('');
    setDepositorBalance(null);
    setBalanceError('');
    setDocumentsOpen(false);
    void readRecord<Consignment>('/consignments', focusedDeposit)
      .then(async (d) => {
        if (!current) return;
        setDepositSnapshot(d);
        try {
          const b = await readRecord<ConsignmentBalance>('/consignments/balances', d.sellerId);
          if (current) setDepositorBalance(b);
        } catch {
          if (current) setBalanceError('Solde indisponible. Consultez les reversements.');
        }
      })
      .catch((e) => {
        if (current) setDossierError(e instanceof Error ? e.message : 'Chargement impossible.');
      })
      .finally(() => {
        if (current) setDossierLoading(false);
      });
    return () => {
      current = false;
    };
  }, [focusedDeposit, revision]);
  useEffect(() => setBalances(balancesData.items), [balancesData.items]);
  useEffect(() => setPayments(paymentsData.items), [paymentsData.items]);

  const operation = (kind: string, input: unknown) => {
    const key = `${kind}:${JSON.stringify(input)}`;
    let id = attempts.current.get(key);
    if (!id) {
      id = Crypto.randomUUID();
      attempts.current.set(key, id);
    }
    return id;
  };
  const load = useCallback(async () => {
    setRevision((value) => value + 1);
  }, []);
  const run = async (action: () => Promise<void>) => {
    const epoch = getSessionScope();
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (e) {
      if (epoch !== getSessionScope()) return;
      setMessage(e instanceof Error ? e.message : 'Opération impossible.');
    } finally {
      if (epoch === getSessionScope()) {
        running.current = false;
        setBusy(false);
      }
    }
  };
  const patch = (key: string, update: Partial<Draft>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...update } : r)));
  const refresh = async () => {
    await Promise.all([load(), refreshStock()]);
  };
  const submit = () =>
    run(async () => {
      const scope = await captureAccountScope();
      if (!sellerId) throw new Error('Choisissez le déposant.');
      if (!reference.trim()) throw new Error('Saisissez une référence de dépôt.');
      if (!contractTerms.trim() || !contractVersion.trim())
        throw new Error('Renseignez les conditions réellement convenues et leur version.');
      const occurredAt = dateValue(date);
      const dueAt = due ? dateValue(due) : undefined;
      if (dueAt !== undefined && dueAt < occurredAt)
        throw new Error('L’échéance ne peut pas précéder le dépôt.');
      const items: ConsignmentEntry[] = rows.map((r) => {
        assertCatalogueBusinessLanguage(r.catalogueReference, r.language);
        if (!r.name.trim()) throw new Error('Chaque article doit avoir un nom.');
        return {
          operationId: r.key,
          catalogueReference: r.catalogueReference,
          catalogueImageUrl: r.catalogueImageUrl,
          name: r.name.trim(),
          productType: r.productType,
          description: r.description.trim() || undefined,
          series: r.series.trim() || undefined,
          identifier: r.identifier.trim() || undefined,
          language: r.language || undefined,
          tcg: r.tcg || undefined,
          ...(r.productType === 'card'
            ? {
                condition: r.condition || undefined,
                gradingCompany: r.gradingCompany || undefined,
                gradingGrade: r.gradingGrade.trim() || undefined,
                gradingCertificate: r.gradingCertificate.trim() || undefined,
              }
            : {}),
          askingPriceCents: amount(r.price, 'Prix'),
          commissionRateBps: amount(r.commission, 'Commission', 10000),
        };
      });
      const input = {
        sellerId,
        flowVersion: 2 as const,
        contractTerms: { version: contractVersion.trim(), text: contractTerms.trim() },
        occurredAt,
        dueAt,
        reference: reference.trim(),
        notes: notes.trim() || undefined,
        items,
      };
      const result = await createConsignment(
        {
          ...input,
          operationId: operation('deposit', input),
        },
        {
          files: rows.flatMap((row, index) =>
            row.photo
              ? [
                  {
                    target: 'itemId' as const,
                    index,
                    file: row.photo,
                    operationId: Crypto.randomUUID(),
                  },
                ]
              : [],
          ),
        },
      );
      scope.assertActive();
      // Clear the saved draft before optional uploads: an upload failure must never duplicate the deposit.
      setRows([fresh()]);
      setStep(0);
      setSellerId('');
      setDate(today());
      setEditingDraft(null);
      setFocusedDeposit(result.consignmentId);
      setDepositSnapshot(null);
      setSearch('');
      setReference('');
      setNotes('');
      setContractTerms('');
      setDue('');
      setTab('history');
      await uploadCurrentFinancialFiles('/consignments', scope);
      scope.assertActive();
      await finishFinancialAttempt('/consignments', scope);
      setMessage(
        'Dépôt enregistré. Lisez et signez le contrat pour rendre les articles disponibles à la vente.',
      );
      await refresh().catch(() => {
        scope.assertActive();
        setMessage('Dépôt enregistré. Actualisez l’historique pour charger les dernières données.');
      });
    });
  function closeCreation() {
    if (busy) return;
    const hasInput = !!(
      sellerId ||
      reference.trim() ||
      date !== today() ||
      notes.trim() ||
      contractTerms.trim() ||
      contractVersion !== '1' ||
      due ||
      rows.length !== 1 ||
      rows.some(
        (row) =>
          row.name.trim() ||
          row.photo ||
          row.price ||
          row.commission !== '30' ||
          row.productType !== 'sealed' ||
          row.description ||
          row.series ||
          row.identifier ||
          row.language ||
          row.tcg ||
          row.condition ||
          row.gradingCompany ||
          row.gradingGrade ||
          row.gradingCertificate,
      )
    );
    if (hasInput)
      Alert.alert(
        'Fermer le nouveau dépôt ?',
        'Conservez votre saisie pour la reprendre pendant cette session, ou abandonnez-la pour recommencer. Aucun dépôt n’est enregistré avant la confirmation.',
        [
          { text: 'Continuer la saisie', style: 'cancel' },
          { text: 'Conserver et fermer', onPress: () => setTab('history') },
          // A submitted attempt must remain recoverable, even after a lost response.
          ...(!Array.from(attempts.current.keys()).some((key) => key.startsWith('deposit:'))
            ? [
                {
                  text: 'Abandonner la saisie',
                  style: 'destructive' as const,
                  onPress: () => {
                    setRows([fresh()]);
                    setStep(0);
                    setSellerId('');
                    setDate(today());
                    setDue('');
                    setReference('');
                    setNotes('');
                    setContractTerms('');
                    setContractVersion('1');
                    setEditingDraft(null);
                    setMessage('');
                    setTab('history');
                  },
                },
              ]
            : []),
        ],
      );
    else setTab('history');
  }
  function backCreation() {
    const target = creationBackTarget(step, busy);
    if (target.kind === 'close') closeCreation();
    else if (target.kind === 'step') {
      setStep(target.step);
      setMessage('');
      creationScroll.current?.scrollTo({ y: 0, animated: false });
    }
  }
  function advance(next: number) {
    try {
      if (next > 0) {
        if (!sellerId) throw new Error('Choisissez le déposant.');
        if (!reference.trim()) throw new Error('Saisissez la référence du dépôt.');
        const occurred = dateValue(date);
        if (due && dateValue(due) < occurred)
          throw new Error('L’échéance ne peut pas précéder le dépôt.');
      }
      if (next > 1) {
        if (!rows.length) throw new Error('Ajoutez un article.');
        rows.forEach((r) => {
          try {
            if (!r.name.trim()) throw new Error('Indiquez le nom de l’article.');
            amount(r.price, 'Prix');
            amount(r.commission, 'Commission', 10000);
          } catch (error) {
            setStep(1);
            setEditingDraft(r.key);
            throw error;
          }
        });
      }
      if (next > 2 && !contractTerms.trim())
        throw new Error('Renseignez les conditions convenues avec le déposant.');
      if (next > 2 && !contractVersion.trim())
        throw new Error('Indiquez la version des conditions.');
      setMessage('');
      setStep(next);
      creationScroll.current?.scrollTo({ y: 0, animated: false });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Vérifiez les informations.');
    }
  }
  function finishArticle(row: Draft) {
    try {
      if (!row.name.trim()) throw new Error('Indiquez le nom de l’article.');
      amount(row.price, 'Prix');
      amount(row.commission, 'Commission', 10000);
      setMessage('');
      setEditingDraft(null);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Vérifiez les informations.');
    }
  }
  function backTo(target: number) {
    setStep(target);
    setMessage('');
    creationScroll.current?.scrollTo({ y: 0, animated: false });
  }
  const totals = rows.reduce(
    (sum, r) => {
      const price = Math.round(Number(r.price.replace(',', '.')) * 100) || 0,
        commission = Math.round((price * Number(r.commission.replace(',', '.'))) / 100) || 0;
      return {
        priceCents: sum.priceCents + price,
        depositorCents: sum.depositorCents + price - commission,
      };
    },
    { priceCents: 0, depositorCents: 0 },
  );
  const pick = () => pickAttachment(true);
  const shareReceipt = (deposit: Consignment) =>
    shareConsignmentReceipt(
      deposit,
      sellers.find((client) => client._id === deposit.sellerId),
    );
  return (
    <PageTransition transitionKey={tab}>
      <Button
        label={
          reference || rows.some((r) => r.name || r.price) || sellerId
            ? 'Reprendre le dépôt'
            : 'Nouveau dépôt'
        }
        onPress={() => setTab('new')}
      />
      <View style={styles.segments}>
        {(
          [
            ['history', 'Dépôts'],
            ['payments', 'À reverser'],
          ] as const
        ).map(([value, label]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: tab === value }}
            style={[styles.segment, tab === value && styles.segmentActive]}
            onPress={() => setTab(value)}
          >
            <Text style={[{ color: colors.text }, styles.segmentText]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Modal
        visible={filterPanelOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setFilterPanelOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Fermer les filtres"
            style={StyleSheet.absoluteFill}
            onPress={() => setFilterPanelOpen(false)}
          />
          <SafeAreaView edges={['bottom']} style={styles.filterSheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Rechercher et filtrer</Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setFilterPanelOpen(false)}
                style={styles.inlineAction}
              >
                <Text style={styles.chipText}>Fermer</Text>
              </Pressable>
            </View>
            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                paddingHorizontal: 20,
                paddingBottom: 12,
              }}
            >
              <View style={styles.searchBar}>
                <Text style={styles.searchIcon}>⌕</Text>
                <TextInput
                  accessibilityLabel={
                    tab === 'payments' ? 'Rechercher un déposant' : 'Rechercher un dépôt'
                  }
                  placeholder={
                    tab === 'payments' ? 'Nom, e-mail ou téléphone' : 'Client ou référence'
                  }
                  placeholderTextColor={colors.secondary}
                  value={tab === 'payments' ? paymentSearch : search}
                  onChangeText={tab === 'payments' ? setPaymentSearch : setSearch}
                  clearButtonMode="while-editing"
                  style={styles.searchInput}
                  returnKeyType="search"
                  keyboardAppearance={dark ? 'dark' : 'light'}
                />
              </View>
              {tab === 'payments' && (
                <Pressable
                  accessibilityRole="button"
                  style={styles.filterFormRow}
                  onPress={() => {
                    const choices = [
                      ['all', 'Tous'],
                      ['due', 'À payer'],
                      ['settled', 'Réglés'],
                      ['regularization', 'Régularisations'],
                    ] as const;
                    if (Platform.OS === 'ios')
                      ActionSheetIOS.showActionSheetWithOptions(
                        {
                          title: 'État du solde',
                          options: [...choices.map(([, label]) => label), 'Annuler'],
                          cancelButtonIndex: choices.length,
                          userInterfaceStyle: dark ? 'dark' : 'light',
                        },
                        (index) => {
                          if (index < choices.length) setBalanceFilter(choices[index][0]);
                        },
                      );
                    else
                      Alert.alert('État du solde', undefined, [
                        ...choices.map(([key, label]) => ({
                          text: label,
                          onPress: () => setBalanceFilter(key),
                        })),
                        { text: 'Annuler', style: 'cancel' },
                      ]);
                  }}
                >
                  <Text style={styles.filterFormLabel}>État du solde</Text>
                  <Text style={styles.filterFormValue}>
                    {
                      {
                        all: 'Tous',
                        due: 'À payer',
                        settled: 'Réglés',
                        regularization: 'Régularisations',
                      }[balanceFilter]
                    }{' '}
                    ›
                  </Text>
                </Pressable>
              )}
              {tab === 'payments' && (
                <Pressable
                  accessibilityRole="button"
                  style={styles.inlineAction}
                  onPress={() => setBalanceFilter('all')}
                >
                  <Text style={styles.chipText}>Réinitialiser les filtres</Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                style={styles.sheetPrimary}
                onPress={() => setFilterPanelOpen(false)}
              >
                <Text style={styles.sheetPrimaryText}>
                  {(() => {
                    const data = tab === 'payments' ? balancesData : historyData;
                    return data.loading || data.error
                      ? 'Afficher les résultats'
                      : `Afficher ${data.items.length} résultat${data.items.length === 1 ? '' : 's'}${data.nextCursor || data.hasPrevious ? ' sur cette page' : ''}`;
                  })()}
                </Text>
              </Pressable>
            </ScrollView>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
      {message ? (
        <Text accessibilityRole="alert" style={[{ color: colors.text }, styles.message]}>
          {message}
        </Text>
      ) : null}
      {busy ? <Text style={[{ color: colors.text }, styles.hint]}>Enregistrement…</Text> : null}
      <View pointerEvents={busy ? 'none' : 'auto'}>
        {tab === 'new' && scannerOriginFocused && (
          <Modal
            visible
            animationType="slide"
            presentationStyle="fullScreen"
            onRequestClose={backCreation}
          >
            <BackdropSafeArea>
              <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              >
                <SheetHeader
                  title="Nouveau dépôt"
                  backLabel={step > 0 ? 'Retour' : 'Dépôts'}
                  onBack={backCreation}
                  disabled={busy}
                  action={{ label: 'Fermer', onPress: closeCreation }}
                />
                <View style={{ paddingHorizontal: 16, paddingTop: 6 }}>
                  <StepProgress
                    steps={['Déposant', 'Articles', 'Conditions', 'Vérifier']}
                    current={step}
                    onSelect={(index) => (index < step ? backTo(index) : advance(index))}
                  />
                </View>
                <ScrollView
                  ref={creationScroll}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ padding: 20 }}
                >
                  {!!message && (
                    <Text
                      accessibilityRole="alert"
                      style={[{ color: colors.text }, styles.message]}
                    >
                      {message}
                    </Text>
                  )}
                  <PageTransition transitionKey={step}>
                    <View style={step === 0 ? undefined : { display: 'none' }}>
                      <View style={{ marginBottom: 16 }}>
                        <PageHeading
                          title="Qui dépose ?"
                          description="Le déposant, la référence et les dates du dépôt."
                        />
                      </View>
                      <ClientPicker
                        clients={sellers}
                        value={sellerId}
                        onChange={(id) => {
                          setSellerId(id);
                          if (id)
                            setMessage((previous) =>
                              previous === 'Choisissez le déposant.' ? '' : previous,
                            );
                        }}
                        onCreate={onCreateClient}
                      />
                      <Field
                        label="Référence du dépôt (obligatoire)"
                        placeholder="Ex. DEP-2026-001"
                        value={reference}
                        onChangeText={(value) => {
                          setReference(value);
                          if (value.trim())
                            setMessage((previous) =>
                              [
                                'Saisissez la référence du dépôt.',
                                'Saisissez une référence de dépôt.',
                              ].includes(previous)
                                ? ''
                                : previous,
                            );
                        }}
                      />
                      <DateField label="Date du dépôt" value={date} onChange={setDate} />
                      <DateField
                        optional
                        label="Échéance facultative"
                        value={due}
                        onChange={setDue}
                      />
                      <Field
                        label="Notes sur le dépôt (facultatif)"
                        value={notes}
                        onChangeText={setNotes}
                      />
                    </View>
                    <View style={step === 1 ? undefined : { display: 'none' }}>
                      <View style={{ marginBottom: 16 }}>
                        <PageHeading
                          title="Articles confiés"
                          description="Le prix convenu et la commission de chaque article."
                        />
                      </View>
                      {rows.map((r, index) => (
                        <View key={r.key}>
                          <View style={{ marginBottom: 10 }}>
                            <RecordCard
                              leading={
                                r.catalogueImageUrl ? (
                                  <CatalogueThumbnail
                                    image={r.catalogueImageUrl}
                                    name={r.name}
                                    size="small"
                                  />
                                ) : undefined
                              }
                              title={r.name || `Article ${index + 1}`}
                              description={
                                r.price
                                  ? `Commission ${r.commission} % · ${{ sealed: 'Scellé', card: 'Carte', other: 'Autre' }[r.productType]}`
                                  : 'Touchez pour compléter'
                              }
                              value={r.price ? `${r.price} ${shopCurrency()}` : 'À compléter'}
                              onPress={() => {
                                setMessage('');
                                setEditingDraft(r.key);
                              }}
                            />
                          </View>
                          {editingDraft === r.key && (
                            <Modal
                              visible
                              animationType="slide"
                              presentationStyle="fullScreen"
                              onRequestClose={() => setEditingDraft(null)}
                            >
                              <BackdropSafeArea>
                                <KeyboardAvoidingView
                                  style={{ flex: 1 }}
                                  behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                                >
                                  <SheetHeader
                                    title={r.name.trim() || `Article ${index + 1}`}
                                    backLabel="Articles"
                                    onBack={() => setEditingDraft(null)}
                                    action={{ label: 'OK', onPress: () => finishArticle(r) }}
                                  />
                                  <ScrollView
                                    keyboardShouldPersistTaps="handled"
                                    contentContainerStyle={{ padding: 20 }}
                                  >
                                    {!!message && (
                                      <Text
                                        accessibilityRole="alert"
                                        style={[{ color: colors.text }, styles.message]}
                                      >
                                        {message}
                                      </Text>
                                    )}
                                    <View style={{ marginBottom: 14 }}>
                                      <SegmentedControl
                                        value={r.productType}
                                        onChange={(productType) => patch(r.key, { productType })}
                                        options={[
                                          { id: 'sealed', label: 'Scellé' },
                                          { id: 'card', label: 'Carte' },
                                          { id: 'other', label: 'Autre' },
                                        ]}
                                      />
                                    </View>
                                    <Field
                                      label="Nom de l’article"
                                      placeholder="Ex. Display Évolutions Prismatiques"
                                      value={r.name}
                                      onChangeText={(name) => {
                                        patch(r.key, { name });
                                        if (name.trim())
                                          setMessage((previous) =>
                                            previous === 'Indiquez le nom de l’article.'
                                              ? ''
                                              : previous,
                                          );
                                      }}
                                    />
                                    <View style={{ flexDirection: 'row', gap: 12 }}>
                                      <View style={{ flex: 1 }}>
                                        <Field
                                          label={`Prix convenu (${shopCurrency()})`}
                                          placeholder="0,00"
                                          value={r.price}
                                          onChangeText={(price) => patch(r.key, { price })}
                                          keyboardType="decimal-pad"
                                        />
                                      </View>
                                      <View style={{ flex: 1 }}>
                                        <Field
                                          label="Commission (%)"
                                          value={r.commission}
                                          onChangeText={(commission) =>
                                            patch(r.key, { commission })
                                          }
                                          keyboardType="decimal-pad"
                                        />
                                      </View>
                                    </View>
                                    <View style={{ marginBottom: 14 }}>
                                      <PercentChips
                                        label="Commission"
                                        values={[15, 20, 25, 30, 35]}
                                        value={r.commission}
                                        onChange={(commission) => patch(r.key, { commission })}
                                      />
                                    </View>
                                    {(() => {
                                      try {
                                        const price = amount(r.price, 'Prix');
                                        const rate = amount(r.commission, 'Commission', 10000);
                                        const commission = Math.round((price * rate) / 10000);
                                        return (
                                          <ResultCard
                                            label="Part du déposant"
                                            value={money(price - commission)}
                                            rows={[
                                              ['Prix convenu', money(price)],
                                              ['Commission boutique', money(commission)],
                                            ]}
                                            note="Repère courant : 15 à 30 % du prix de vente."
                                          />
                                        );
                                      } catch {
                                        return (
                                          <Text style={[{ color: colors.text }, styles.hint]}>
                                            Saisissez le prix et la commission pour voir la part du
                                            déposant.
                                          </Text>
                                        );
                                      }
                                    })()}
                                    <FormSection
                                      title="Informations de l’article"
                                      summary={
                                        [
                                          r.series,
                                          r.identifier,
                                          r.language.toUpperCase(),
                                          r.description.trim() ? 'Description renseignée' : '',
                                        ]
                                          .filter(Boolean)
                                          .join(' · ') ||
                                        'Jeu, série, langue et description (facultatif)'
                                      }
                                    >
                                      <Choices
                                        value={r.tcg}
                                        onChange={(tcg) => patch(r.key, { tcg })}
                                        values={[
                                          ['', 'Sans jeu'],
                                          ['pokemon', 'Pokémon'],
                                          ['riftbound', 'Riftbound'],
                                          ['other', 'Autre'],
                                        ]}
                                      />
                                      <Field
                                        label="Description"
                                        value={r.description}
                                        onChangeText={(description) =>
                                          patch(r.key, { description })
                                        }
                                      />
                                      <View style={{ marginBottom: 14 }}>
                                        <SeriesField
                                          tcg={r.tcg || 'pokemon'}
                                          value={r.series}
                                          onChangeText={(series) => patch(r.key, { series })}
                                        />
                                      </View>
                                      <Field
                                        label="Référence ou numéro (facultatif)"
                                        value={r.identifier}
                                        onChangeText={(identifier) => patch(r.key, { identifier })}
                                      />
                                      {r.catalogueReference ? (
                                        <Text style={{ color: colors.text }}>
                                          CardCorpus · {r.catalogueReference.printedLanguage} ·{' '}
                                          {r.catalogueReference.cardId}
                                        </Text>
                                      ) : (
                                        <Choices
                                          value={r.language}
                                          onChange={(language) => patch(r.key, { language })}
                                          values={[
                                            ['', 'Langue libre'],
                                            ...manualCatalogLanguages.map(
                                              (language) =>
                                                [language, catalogLanguageName(language)] as [
                                                  BusinessLanguage,
                                                  string,
                                                ],
                                            ),
                                          ]}
                                        />
                                      )}
                                    </FormSection>
                                    {r.productType === 'card' && (
                                      <FormSection
                                        title="État et gradation"
                                        summary={
                                          [r.condition, r.gradingCompany, r.gradingGrade]
                                            .filter(Boolean)
                                            .join(' · ') ||
                                          'État, société, note et certificat (facultatif)'
                                        }
                                      >
                                        <SelectionField
                                          label="État de la carte"
                                          value={r.condition}
                                          onChange={(condition) =>
                                            patch(r.key, {
                                              condition: condition as Draft['condition'],
                                            })
                                          }
                                          options={[
                                            { value: '', label: 'Non renseigné' },
                                            { value: 'M', label: 'M · Neuf' },
                                            { value: 'NM', label: 'NM · Quasi neuf' },
                                            { value: 'EX', label: 'EX · Excellent' },
                                            { value: 'GD', label: 'GD · Bon état' },
                                            { value: 'LP', label: 'LP · Légèrement joué' },
                                            { value: 'PL', label: 'PL · Joué' },
                                            { value: 'PO', label: 'PO · Abîmé' },
                                          ]}
                                        />
                                        <GradingCompanyPicker
                                          value={r.gradingCompany}
                                          onChange={(gradingCompany) =>
                                            patch(r.key, { gradingCompany })
                                          }
                                        />
                                        {r.gradingCompany ? (
                                          <>
                                            <GradeField
                                              value={r.gradingGrade}
                                              onChange={(gradingGrade) =>
                                                patch(r.key, { gradingGrade })
                                              }
                                            />
                                            <Field
                                              label="Certificat"
                                              value={r.gradingCertificate}
                                              onChangeText={(gradingCertificate) =>
                                                patch(r.key, {
                                                  gradingCertificate,
                                                })
                                              }
                                            />
                                          </>
                                        ) : null}
                                      </FormSection>
                                    )}
                                    <FormSection
                                      title="Photos et justificatifs"
                                      summary={
                                        (r.photo
                                          ? r.photo.mimeType.startsWith('image/')
                                            ? 'Photo ajoutée'
                                            : r.photo.name
                                          : '') || 'Ajouter une photo ou un document (facultatif)'
                                      }
                                    >
                                      {!r.photo && r.catalogueImageUrl && (
                                        <CatalogueThumbnail
                                          image={r.catalogueImageUrl}
                                          name={r.name}
                                        />
                                      )}
                                      <AttachmentPreview
                                        outlinedActions
                                        current={r.photo}
                                        allowPdf
                                        onUse={(photo) => patch(r.key, { photo })}
                                      />
                                    </FormSection>
                                    {rows.length > 1 && (
                                      <Button
                                        label="Retirer cet article"
                                        secondary
                                        onPress={() => {
                                          setRows((current) =>
                                            current.filter((item) => item.key !== r.key),
                                          );
                                          setEditingDraft(null);
                                        }}
                                      />
                                    )}
                                  </ScrollView>
                                  <View style={styles.footer}>
                                    <Button
                                      label="Terminer cet article"
                                      onPress={() => finishArticle(r)}
                                    />
                                  </View>
                                </KeyboardAvoidingView>
                              </BackdropSafeArea>
                            </Modal>
                          )}
                        </View>
                      ))}
                      <View style={{ flexDirection: 'row', gap: 10 }}>
                        <View style={{ flex: 1 }}>
                          <Button
                            label="Scanner une carte"
                            secondary
                            disabled={busy}
                            onPress={openCardScanner}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Button
                            label="Ajouter un article"
                            secondary
                            onPress={() => {
                              const row = fresh();
                              setRows((current) => [...current, row]);
                              setEditingDraft(row.key);
                            }}
                          />
                        </View>
                      </View>
                    </View>
                    <View style={step === 2 ? undefined : { display: 'none' }}>
                      <ConsignmentTerms
                        terms={contractTerms}
                        version={contractVersion}
                        onTermsChange={(value) => {
                          setContractTerms(value);
                          if (value.trim())
                            setMessage((previous) =>
                              previous === 'Renseignez les conditions convenues avec le déposant.'
                                ? ''
                                : previous,
                            );
                        }}
                        onVersionChange={(value) => {
                          setContractVersion(value);
                          if (value.trim())
                            setMessage((previous) =>
                              previous === 'Indiquez la version des conditions.' ? '' : previous,
                            );
                        }}
                      />
                    </View>
                    <View style={step === 3 ? { gap: 12 } : { display: 'none' }}>
                      <PageHeading
                        title="Tout est bon ?"
                        description="Vérifiez le contrat avant de le préparer."
                      />
                      <ResultCard
                        label="Part prévisionnelle du déposant"
                        value={money(totals.depositorCents)}
                        rows={[
                          [
                            'Déposant',
                            sellers.find((s) => s._id === sellerId)?.name || 'Déposant sélectionné',
                          ],
                          ['Référence', reference || '—'],
                          [
                            'Dépôt',
                            `${draftDateLabel(date)}${due ? ` · échéance ${draftDateLabel(due)}` : ''}`,
                          ],
                          ['Prix convenus', money(totals.priceCents)],
                          ['Commission boutique', money(totals.priceCents - totals.depositorCents)],
                        ]}
                        note="La commission porte sur le prix de vente. Aucun versement n’est attesté : après enregistrement, lecture du contrat, signatures puis mise en vente."
                      />
                      <SectionTitle label={`Articles (${rows.length})`} />
                      {rows.map((row) => (
                        <RecordCard
                          key={row.key}
                          leading={
                            row.catalogueImageUrl ? (
                              <CatalogueThumbnail
                                image={row.catalogueImageUrl}
                                name={row.name}
                                size="small"
                              />
                            ) : undefined
                          }
                          title={row.name}
                          description={`Commission ${row.commission} %`}
                          value={money(Math.round(Number(row.price.replace(',', '.')) * 100 || 0))}
                          onPress={() => {
                            setStep(1);
                            setEditingDraft(row.key);
                          }}
                        />
                      ))}
                      <SectionTitle label={`Conditions · version ${contractVersion}`} />
                      <Text numberOfLines={6} style={[{ color: colors.text }, styles.hint]}>
                        {contractTerms}
                      </Text>
                    </View>
                  </PageTransition>
                </ScrollView>
                <View style={styles.footer}>
                  <FlowFooter
                    summary={[
                      {
                        label: 'Articles',
                        value: String(rows.filter((r) => r.name || r.price).length),
                      },
                      { label: 'Prix convenus', value: money(totals.priceCents) },
                      { label: 'Part déposant', value: money(totals.depositorCents), strong: true },
                    ]}
                  >
                    <Button
                      label={
                        busy
                          ? 'Enregistrement…'
                          : step === 3
                            ? 'Préparer le contrat'
                            : [
                                'Continuer vers les articles',
                                'Continuer vers les conditions',
                                'Vérifier le dépôt',
                              ][step]
                      }
                      disabled={busy}
                      onPress={() => (step === 3 ? void submit() : advance(step + 1))}
                    />
                  </FlowFooter>
                </View>
              </KeyboardAvoidingView>
            </BackdropSafeArea>
          </Modal>
        )}
        {tab === 'history' && (
          <>
            <Pagination data={historyData} />
            {focusedDeposit &&
              !depositSnapshot &&
              !deposits.some((d) => d._id === focusedDeposit) && (
                <View style={styles.card}>
                  <Text style={[{ color: colors.text }, styles.hint]}>
                    {dossierLoading
                      ? 'Chargement du dossier…'
                      : dossierError || 'Dossier non présent sur cette page.'}
                  </Text>
                  <Button label="Réessayer" onPress={() => void load()} />
                  <Button label="Retour aux dépôts" onPress={() => setFocusedDeposit(null)} />
                </View>
              )}
            <View style={!focusedDeposit && deposits.length ? styles.group : undefined}>
              {(focusedDeposit
                ? [depositSnapshot ?? deposits.find((d) => d._id === focusedDeposit)].filter(
                    (d): d is Consignment => Boolean(d),
                  )
                : deposits
              )
                .filter((d) =>
                  [d.reference, d.sellerName, ...d.items.map((i) => i.name)]
                    .join(' ')
                    .toLocaleLowerCase()
                    .includes(focusedDeposit ? '' : search.toLocaleLowerCase()),
                )
                .map((d) =>
                  !focusedDeposit ? (
                    <Pressable
                      key={d._id}
                      accessibilityRole="button"
                      onPress={() => {
                        setDepositSnapshot(d);
                        setFocusedDeposit(d._id);
                        setExpandedArticle(null);
                      }}
                      style={styles.depositRow}
                    >
                      <View style={styles.avatar}>
                        <Text style={[{ color: colors.text }, styles.avatarText]}>
                          {(d.sellerName || d.reference)
                            .split(' ')
                            .filter(Boolean)
                            .slice(0, 2)
                            .map((part) => part[0])
                            .join('')
                            .toUpperCase()}
                        </Text>
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[{ color: colors.text }, styles.rowTitle]}>
                          {d.sellerName || d.reference}
                        </Text>
                        <Text style={[{ color: colors.text }, styles.rowSubtitle]}>
                          {d.items.length} article(s) ·{' '}
                          {d.items.filter((item) => item.status === 'sold').length} vendu(s)
                        </Text>
                        <Text style={[{ color: colors.text }, styles.rowSubtitle]}>
                          {d.reference}
                          {d.dueAt
                            ? ` · ${new Date(d.dueAt).toLocaleDateString('fr-BE', { timeZone: shopTimezone() })}`
                            : ''}
                        </Text>
                      </View>
                      <Text style={[{ color: colors.text }, styles.tag]}>
                        {d.flowVersion === 2 && d.contractStatus !== 'signed'
                          ? 'À signer'
                          : d.items.some((item) => item.status === 'available')
                            ? 'En cours'
                            : 'Clôturé'}
                      </Text>
                      <Text style={[{ color: colors.text }, styles.chevron]}>›</Text>
                    </Pressable>
                  ) : (
                    <NativeDetail
                      key={d._id}
                      id={`consignment:${d._id}`}
                      title={d.reference}
                      onClose={() => setFocusedDeposit(null)}
                    >
                      <BackdropSafeArea>
                        <KeyboardAvoidingView
                          style={{ flex: 1 }}
                          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                        >
                          <ScrollView
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ padding: 20 }}
                          >
                            <Text style={styles.detailTitle}>
                              {d.sellerName || 'Dossier de dépôt'}
                            </Text>
                            <Text style={styles.detailSubtitle}>
                              {d.reference} · {new Date(d.occurredAt).toLocaleDateString('fr-BE')}
                              {d.dueAt
                                ? ` · Échéance ${new Date(d.dueAt).toLocaleDateString('fr-BE', { timeZone: shopTimezone() })}`
                                : ''}
                            </Text>
                            {!!message && (
                              <Text
                                accessibilityRole="alert"
                                style={[{ color: colors.text }, styles.message]}
                              >
                                {message}
                              </Text>
                            )}
                            {dossierLoading && (
                              <Text style={[{ color: colors.text }, styles.hint]}>
                                Actualisation du dossier…
                              </Text>
                            )}
                            {!!dossierError && (
                              <View style={styles.card}>
                                <Text
                                  accessibilityRole="alert"
                                  style={[{ color: colors.text }, styles.message]}
                                >
                                  {dossierError}
                                </Text>
                                <Button label="Actualiser le dossier" onPress={() => void load()} />
                              </View>
                            )}
                            <View style={styles.hero}>
                              <Text style={[{ color: colors.text }, styles.hint]}>
                                Solde du déposant · tous ses dépôts
                              </Text>
                              <Text style={[{ color: colors.text }, styles.heroAmount]}>
                                {depositorBalance
                                  ? money(depositorBalance.balanceCents)
                                  : balanceError
                                    ? '—'
                                    : '…'}
                              </Text>
                              <Text style={[{ color: colors.text }, styles.tag]}>
                                {balanceError ||
                                  (depositorBalance
                                    ? depositorBalance.balanceCents > 0
                                      ? 'À reverser'
                                      : depositorBalance.balanceCents < 0
                                        ? 'Régularisation'
                                        : 'À jour'
                                    : 'Chargement')}
                              </Text>
                            </View>
                            <Text style={styles.detailSubtitle}>
                              {d.items.filter((item) => item.status === 'sold').length} vendu(s) ·{' '}
                              {d.items.filter((item) => item.status === 'available').length}{' '}
                              disponible(s) ·{' '}
                              {d.items.filter((item) => item.status === 'returned').length}{' '}
                              restitué(s)
                            </Text>
                            {!!d.notes && <Text style={styles.detailSubtitle}>{d.notes}</Text>}
                            <View style={styles.card}>
                              <Text style={[{ color: colors.text }, styles.title]}>
                                Articles confiés
                              </Text>
                              {d.items.map((item) => (
                                <View key={item._id} style={styles.article}>
                                  <Pressable
                                    accessibilityRole="button"
                                    onPress={() =>
                                      setExpandedArticle(
                                        expandedArticle === item._id ? null : item._id,
                                      )
                                    }
                                  >
                                    <Text style={[{ color: colors.text }, styles.title]}>
                                      {item.name} ›
                                    </Text>
                                  </Pressable>
                                  <Text style={[{ color: colors.text }, styles.hint]}>
                                    {item.productType === 'sealed'
                                      ? 'Scellé'
                                      : item.productType === 'other'
                                        ? 'Autre article'
                                        : 'Carte'}{' '}
                                    ·{' '}
                                    {item.status === 'sold'
                                      ? 'Vendu'
                                      : item.status === 'returned'
                                        ? 'Restitué'
                                        : 'Disponible'}
                                  </Text>
                                  {expandedArticle === item._id && (
                                    <NativeDetail
                                      id={`consignment-item:${item._id}`}
                                      title={item.name}
                                      onClose={() => setExpandedArticle(null)}
                                    >
                                      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
                                        {item.description ? (
                                          <Text style={[{ color: colors.text }, styles.hint]}>
                                            {item.description}
                                          </Text>
                                        ) : null}
                                        <Text style={[{ color: colors.text }, styles.hint]}>
                                          Prix convenu{' '}
                                          {money(
                                            item.agreedPriceCents ?? item.askingPriceCents ?? 0,
                                          )}{' '}
                                          · Commission {(item.commissionRateBps ?? 3000) / 100} %
                                        </Text>
                                        {item.events?.map((event) => (
                                          <Text
                                            key={event._id}
                                            style={[{ color: colors.text }, styles.hint]}
                                          >
                                            {new Date(event.occurredAt).toLocaleDateString(
                                              'fr-BE',
                                              { timeZone: shopTimezone() },
                                            )}{' '}
                                            ·{' '}
                                            {event.kind === 'return'
                                              ? 'Restitution au déposant'
                                              : `Accord : ${money(event.askingPriceCents ?? 0)}, commission ${(event.commissionRateBps ?? 0) / 100} % · ${event.authorizationNote ?? ''}`}
                                          </Text>
                                        ))}
                                        {item.photos?.map((p) => (
                                          <AttachmentTile
                                            key={p._id}
                                            file={p}
                                            onPress={() =>
                                              void run(() =>
                                                openAttachment(p._id, p.filename, p.contentType),
                                              )
                                            }
                                          />
                                        ))}
                                        <AttachmentPreview
                                          current={null}
                                          allowPdf
                                          onUse={(photo) => {
                                            if (photo)
                                              void run(async () => {
                                                await uploadItemAttachment(item._id, photo);
                                                await load();
                                              });
                                          }}
                                        />
                                        {item.status === 'available' && (
                                          <>
                                            <Button
                                              label="Modifier l’accord"
                                              onPress={() => {
                                                setEditing(item);
                                                setTermPrice(
                                                  (
                                                    (item.agreedPriceCents ??
                                                      item.askingPriceCents ??
                                                      0) / 100
                                                  ).toFixed(2),
                                                );
                                                setTermRate(
                                                  String((item.commissionRateBps ?? 3000) / 100),
                                                );
                                                setAuthorization('');
                                              }}
                                            />
                                            <Button
                                              label="Préparer une restitution signée"
                                              onPress={() => {
                                                setDocumentsOpen(true);
                                                setMessage(
                                                  'Sélectionnez les articles dans Documents et restitution.',
                                                );
                                              }}
                                            />
                                          </>
                                        )}
                                        {editing?._id === item._id && (
                                          <View>
                                            <Field
                                              label={`Nouveau prix convenu (${shopCurrency()})`}
                                              value={termPrice}
                                              onChangeText={setTermPrice}
                                              keyboardType="decimal-pad"
                                            />
                                            <Field
                                              label="Commission convenue (%)"
                                              value={termRate}
                                              onChangeText={setTermRate}
                                              keyboardType="decimal-pad"
                                            />
                                            <Field
                                              label="Autorisation du déposant (date et accord)"
                                              value={authorization}
                                              onChangeText={setAuthorization}
                                            />
                                            <Button
                                              label="Enregistrer l’accord autorisé"
                                              onPress={() =>
                                                void run(async () => {
                                                  if (!authorization.trim())
                                                    throw new Error(
                                                      'Indiquez l’autorisation du déposant.',
                                                    );
                                                  const input = {
                                                    itemId: item._id,
                                                    askingPriceCents: amount(termPrice, 'Prix'),
                                                    commissionRateBps: amount(
                                                      termRate,
                                                      'Commission',
                                                      10000,
                                                    ),
                                                    authorizationNote: authorization.trim(),
                                                  };
                                                  await updateConsignmentTerms({
                                                    ...input,
                                                    operationId: operation('terms', input),
                                                  });
                                                  attempts.current.delete(
                                                    `terms:${JSON.stringify(input)}`,
                                                  );
                                                  setEditing(null);
                                                  await refresh();
                                                })
                                              }
                                            />
                                            <Button
                                              label="Fermer"
                                              onPress={() => setEditing(null)}
                                            />
                                          </View>
                                        )}
                                      </ScrollView>
                                    </NativeDetail>
                                  )}
                                </View>
                              ))}
                            </View>
                            {d.flowVersion === 2 && d.contractStatus !== 'signed' && (
                              <View style={styles.card}>
                                <Text style={styles.rowTitle}>
                                  Contrat à signer · révision {d.contractRevision ?? 1}
                                </Text>
                                <Text style={styles.hint}>
                                  Les articles ne sont pas encore proposés à la vente. Après
                                  modification d’accord, préparez une nouvelle version dans les
                                  options du document.
                                </Text>
                                <ReceiptSigning
                                  kind="consignment"
                                  targetId={d._id}
                                  onSigned={() => {
                                    void refresh();
                                  }}
                                />
                              </View>
                            )}
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ expanded: documentsOpen }}
                              onPress={() => setDocumentsOpen(!documentsOpen)}
                              style={styles.documentRow}
                            >
                              <Text style={[{ color: colors.text }, styles.rowTitle]}>
                                Contrat et documents
                              </Text>
                              <Text style={[{ color: colors.text }, styles.chevron]}>
                                {documentsOpen ? '⌄' : '›'}
                              </Text>
                            </Pressable>
                            {documentsOpen && (
                              <NativeDetail
                                id={`consignment-documents:${d._id}`}
                                title="Contrat et documents"
                                onClose={() => setDocumentsOpen(false)}
                              >
                                <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
                                  <ReceiptSigning
                                    kind="consignment"
                                    targetId={d._id}
                                    onSigned={() => {
                                      void refresh();
                                    }}
                                  />
                                  <ConsignmentDocuments deposit={d} onChanged={refresh} />
                                  <Pressable
                                    accessibilityRole="button"
                                    style={styles.chip}
                                    onPress={() => void run(() => shareReceipt(d))}
                                  >
                                    <Text style={[{ color: colors.text }, styles.chipText]}>
                                      Partager une copie non signée
                                    </Text>
                                  </Pressable>
                                  <Text style={[{ color: colors.text }, styles.hint]}>
                                    Les reversements sont regroupés par déposant, pour l’ensemble de
                                    ses dépôts.
                                  </Text>
                                </ScrollView>
                              </NativeDetail>
                            )}
                          </ScrollView>
                          <View style={styles.footer}>
                            <Button
                              label="Voir le solde du déposant"
                              onPress={() => {
                                setPaymentSearch(d.sellerName || '');
                                setBalanceFilter('all');
                                setFocusedDeposit(null);
                                setTab('payments');
                              }}
                            />
                          </View>
                        </KeyboardAvoidingView>
                      </BackdropSafeArea>
                    </NativeDetail>
                  ),
                )}
            </View>
            {!historyData.loading && !historyData.error && !focusedDeposit && !deposits.length && (
              <Text style={[{ color: colors.text }, styles.hint]}>
                Aucun dépôt enregistré. Touchez « Nouveau dépôt » pour commencer.
              </Text>
            )}
          </>
        )}
        {tab === 'payments' && (
          <>
            <Text style={[{ color: colors.text }, styles.hint]}>
              Consultez les sommes dues à chaque déposant, puis enregistrez les versements
              effectués. Les ventes « À encaisser » sont exclues des sommes à reverser.
            </Text>
            <View style={styles.card}>
              <Text style={[{ color: colors.text }, styles.title]}>
                {money(balances.reduce((sum, b) => sum + Math.max(0, b.balanceCents), 0))} à
                reverser sur cette page
              </Text>
              <Text style={[{ color: colors.text }, styles.hint]}>
                {balances.filter((b) => b.balanceCents > 0).length} déposant
                {balances.filter((b) => b.balanceCents > 0).length > 1 ? 's' : ''} sur cette page
              </Text>
            </View>
            <Pagination data={balancesData} />
            {balances
              .filter(
                (b) =>
                  balanceFilter === 'all' ||
                  (balanceFilter === 'due'
                    ? b.balanceCents > 0
                    : balanceFilter === 'regularization'
                      ? b.balanceCents < 0
                      : b.balanceCents === 0 && (b.earnedCents > 0 || b.paidCents > 0)),
              )
              .filter((b) => {
                const client = sellers.find((s) => s._id === b.sellerId);
                return [b.sellerName, client?.email, client?.phone]
                  .filter(Boolean)
                  .join(' ')
                  .toLocaleLowerCase('fr')
                  .includes(paymentSearch.trim().toLocaleLowerCase('fr'));
              })
              .map((b) => (
                <View key={b.sellerId} style={styles.card}>
                  <Text style={[{ color: colors.text }, styles.title]}>{b.sellerName}</Text>
                  <Text style={[{ color: colors.text }, styles.hint]}>
                    Part déposant exigible : {money(b.earnedCents)}
                  </Text>
                  <Text style={[{ color: colors.text }, styles.hint]}>
                    Déjà versé : {money(b.paidCents)}
                  </Text>
                  <Text style={[{ color: colors.text }, styles.title]}>
                    {b.balanceCents < 0
                      ? `Régularisation à récupérer : ${money(-b.balanceCents)}`
                      : `À reverser : ${money(b.balanceCents)}`}
                  </Text>
                  {b.balanceCents > 0 && (
                    <Button
                      label="Marquer payé"
                      onPress={() => {
                        setMessage('');
                        setPaymentSeller(b.sellerId);
                        setPaymentAmount((b.balanceCents / 100).toFixed(2));
                        setPaymentReference('');
                        setPaymentDate(today());
                        setPaymentMethod('Virement');
                      }}
                    />
                  )}
                </View>
              ))}
            {!balancesData.loading &&
              !balancesData.error &&
              balanceFilter === 'due' &&
              !balances.some((b) => b.balanceCents > 0) && (
                <Text style={[{ color: colors.text }, styles.hint]}>
                  Aucune somme à reverser dans les résultats chargés.
                </Text>
              )}
            {paymentSeller && (
              <Modal
                visible
                animationType="slide"
                transparent
                onRequestClose={() => {
                  if (!busy) setPaymentSeller('');
                }}
              >
                <View style={styles.modalBackdrop}>
                  <View style={styles.modalCard}>
                    <ScrollView
                      keyboardShouldPersistTaps="handled"
                      contentContainerStyle={styles.modalContent}
                    >
                      <Text style={[{ color: colors.text }, styles.title]}>
                        Versement à {balances.find((b) => b.sellerId === paymentSeller)?.sellerName}
                      </Text>
                      {!!message && (
                        <Text
                          accessibilityRole="alert"
                          style={[{ color: colors.text }, styles.message]}
                        >
                          {message}
                        </Text>
                      )}
                      <Field
                        label={`Montant versé (${shopCurrency()})`}
                        value={paymentAmount}
                        onChangeText={setPaymentAmount}
                        keyboardType="decimal-pad"
                      />
                      <DateField
                        label="Date du versement"
                        value={paymentDate}
                        onChange={setPaymentDate}
                      />
                      <Text style={[{ color: colors.text }, styles.title]}>
                        Mode du versement effectué
                      </Text>
                      <Choices
                        value={paymentMethod}
                        onChange={setPaymentMethod}
                        values={[
                          ['Virement', 'Virement'],
                          ['Espèces', 'Espèces'],
                        ]}
                      />
                      <Field
                        label="Référence du paiement"
                        value={paymentReference}
                        onChangeText={setPaymentReference}
                      />
                      <Text style={[{ color: colors.text }, styles.hint]}>
                        Enregistrez uniquement un paiement déjà effectué. Vous pouvez réduire le
                        montant pour un versement partiel ; aucun transfert d’argent n’est
                        déclenché.
                      </Text>
                      <Button
                        disabled={busy}
                        label={busy ? 'Enregistrement…' : 'Confirmer : je l’ai payé'}
                        onPress={() =>
                          void run(async () => {
                            const scope = await captureAccountScope();
                            const amountCents = amount(paymentAmount, 'Montant');
                            if (
                              amountCents <= 0 ||
                              amountCents >
                                (balances.find((b) => b.sellerId === paymentSeller)?.balanceCents ??
                                  0)
                            )
                              throw new Error(
                                'Le montant doit être positif et ne pas dépasser le solde.',
                              );
                            if (!paymentMethod.trim())
                              throw new Error('Indiquez le mode de paiement.');
                            const input = {
                              sellerId: paymentSeller,
                              amountCents,
                              occurredAt: dateValue(paymentDate),
                              method: paymentMethod.trim(),
                              reference: paymentReference.trim() || undefined,
                            };
                            await recordConsignmentPayment({
                              ...input,
                              operationId: operation('payment', input),
                            });
                            scope.assertActive();
                            attempts.current.delete(`payment:${JSON.stringify(input)}`);
                            setPaymentSeller('');
                            await finishFinancialAttempt('/consignments/payments', scope);
                            setMessage('Versement enregistré.');
                            await load().catch(() => {
                              scope.assertActive();
                              setMessage('Versement enregistré. Actualisez l’historique.');
                            });
                          })
                        }
                      />
                      <Button
                        disabled={busy}
                        label="Annuler"
                        onPress={() => setPaymentSeller('')}
                      />
                    </ScrollView>
                  </View>
                </View>
              </Modal>
            )}
            <Text style={[{ color: colors.text }, styles.title]}>Historique des versements</Text>
            <Pagination data={paymentsData} />
            {!paymentsData.loading && !paymentsData.error && !payments.length && (
              <Text style={{ color: colors.secondary }}>Aucun versement enregistré.</Text>
            )}
            {payments.map((p) => (
              <View key={p._id} style={styles.card}>
                <Text style={[{ color: colors.text }, styles.title]}>
                  {p.sellerName} · {money(p.amountCents)}
                </Text>
                <Text style={[{ color: colors.text }, styles.hint]}>
                  {new Date(p.occurredAt).toLocaleDateString('fr-BE', { timeZone: shopTimezone() })}{' '}
                  · {p.method}
                  {p.reference ? ` · ${p.reference}` : ''}
                </Text>
              </View>
            ))}
          </>
        )}
      </View>
    </PageTransition>
  );
}
const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    sheetOverlay: {
      flex: 1,
      justifyContent: 'flex-end',
      backgroundColor: colors.overlay,
    },
    filterSheet: {
      maxHeight: '85%',
      backgroundColor: colors.background,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      overflow: 'hidden',
    },
    sheetHandle: {
      width: 36,
      height: 5,
      borderRadius: 3,
      backgroundColor: colors.placeholder,
      alignSelf: 'center',
      marginTop: 10,
    },
    filterFormRow: {
      minHeight: 49,
      paddingHorizontal: 15,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.surface,
      borderRadius: 15,
    },
    filterFormLabel: { fontSize: 15, color: colors.text, flex: 1 },
    filterFormValue: { fontSize: 14, color: colors.secondary },
    sheetPrimary: {
      minHeight: 49,
      borderRadius: 13,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 6,
    },
    sheetPrimaryText: {
      fontSize: 16,
      fontWeight: '600',
      color: colors.onAccent,
    },
    detailNav: {
      height: 51,
      paddingHorizontal: 20,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    detailBack: { fontSize: 15, color: colors.accent },
    detailNavTitle: {
      fontSize: 15,
      fontWeight: '600',
      color: colors.text,
      flex: 1,
      textAlign: 'center',
    },
    detailTitle: {
      fontSize: 32,
      fontWeight: '700',
      letterSpacing: -1,
      color: colors.text,
      marginBottom: 7,
    },
    detailSubtitle: { fontSize: 13, color: colors.secondary, marginBottom: 18 },
    sheetHeader: {
      height: 56,
      paddingHorizontal: 20,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sheetTitle: { fontSize: 19, fontWeight: '700', color: colors.text },
    inlineAction: {
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: 4,
    },
    searchBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      minHeight: 44,
      backgroundColor: colors.border,
      borderRadius: 11,
      paddingHorizontal: 12,
      marginBottom: 18,
    },
    searchInput: { flex: 1, minHeight: 44, fontSize: 15, color: colors.text },
    searchIcon: { fontSize: 22, color: colors.secondary },
    sectionLabel: {
      fontSize: 12,
      color: colors.secondary,
      marginBottom: 10,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
    },
    segments: {
      flexDirection: 'row',
      padding: 3,
      borderRadius: 9,
      backgroundColor: colors.border,
      marginTop: 15,
      marginBottom: 12,
    },
    segment: {
      flex: 1,
      minHeight: 32,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 7,
    },
    segmentActive: {
      backgroundColor: colors.surface,
      shadowColor: colors.shadow,
      shadowOpacity: 0.08,
      shadowRadius: 2,
      shadowOffset: { width: 0, height: 1 },
    },
    segmentText: { fontSize: 12, color: colors.text },
    group: {
      borderRadius: 15,
      overflow: 'hidden',
      backgroundColor: colors.surface,
      marginVertical: 12,
    },
    depositRow: {
      flexDirection: 'row',
      gap: 11,
      alignItems: 'center',
      paddingVertical: 14,
      paddingHorizontal: 15,
      minHeight: 72,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    avatar: {
      height: 41,
      width: 41,
      borderRadius: 21,
      backgroundColor: colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { fontSize: 14, fontWeight: '600', color: colors.accent },
    rowTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
    rowSubtitle: { fontSize: 12, color: colors.secondary },
    tag: {
      fontSize: 11,
      fontWeight: '600',
      color: colors.accent,
      backgroundColor: colors.accentSoft,
      paddingVertical: 4,
      paddingHorizontal: 8,
      borderRadius: 7,
    },
    chevron: { fontSize: 21, color: colors.secondary },
    hero: {
      alignItems: 'center',
      padding: 20,
      borderRadius: 16,
      backgroundColor: colors.surface,
      marginVertical: 12,
      gap: 7,
    },
    heroAmount: {
      fontSize: 34,
      fontWeight: '700',
      letterSpacing: -1,
      color: colors.text,
    },
    documentRow: {
      minHeight: 57,
      paddingHorizontal: 15,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: 15,
      backgroundColor: colors.surface,
      marginVertical: 12,
    },
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      paddingHorizontal: 16,
      paddingVertical: 8,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      backgroundColor: colors.surface,
    },
    footer: {
      paddingHorizontal: 20,
      paddingTop: 12,
      paddingBottom: 18,
      backgroundColor: colors.background,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 16,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: colors.overlay,
      padding: 20,
      justifyContent: 'center',
    },
    modalCard: {
      maxHeight: '85%',
      backgroundColor: colors.surface,
      borderRadius: 14,
    },
    modalContent: { padding: 20 },
    step: {
      color: colors.secondary,
      fontSize: 12,
      fontWeight: '700',
      marginVertical: 12,
    },
    heading: {
      fontSize: 25,
      fontWeight: '700',
      color: colors.accent,
      marginBottom: 12,
    },
    title: {
      fontSize: 17,
      fontWeight: '600',
      color: colors.text,
      marginBottom: 6,
    },
    card: {
      padding: 16,
      backgroundColor: colors.surface,
      borderRadius: 16,
      marginVertical: 8,
      borderWidth: 1,
      borderColor: colors.border,
    },
    article: {
      borderTopWidth: 1,
      borderColor: colors.border,
      paddingTop: 14,
      marginTop: 14,
    },
    hint: {
      color: colors.secondary,
      fontSize: 13,
      lineHeight: 18,
      marginVertical: 4,
    },
    message: {
      color: colors.accent,
      backgroundColor: colors.infoSoft,
      padding: 12,
      marginVertical: 8,
      borderRadius: 8,
    },
    row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
    chip: {
      minHeight: 44,
      justifyContent: 'center',
      padding: 10,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 8,
      backgroundColor: colors.surface,
    },
    selected: { backgroundColor: colors.infoSoft, borderColor: colors.accent },
    chipText: { color: colors.accent, fontWeight: '600' },
    button: {
      minHeight: 49,
      justifyContent: 'center',
      padding: 14,
      marginVertical: 5,
      backgroundColor: colors.accent,
      borderRadius: 13,
      alignItems: 'center',
    },
    buttonText: { color: colors.onAccent, fontWeight: '600' },
    disabled: { opacity: 0.5 },
  });
