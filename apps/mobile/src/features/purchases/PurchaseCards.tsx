import * as Crypto from 'expo-crypto';
import { Button } from 'heroui-native/button';
import { ScanLine } from 'lucide-react-native';
import { type ComponentRef, useRef } from 'react';
import type { ScrollView } from 'react-native';
import { purchaseEntryValue } from '../../../../../packages/domain/src/purchaseEntry';
import { expandPurchaseQuantity } from '../../../../../packages/domain/src/purchaseQuantity';
import { SectionTitle } from '../../components/workspace/PageHeading';
import { RecordCard } from '../../components/workspace/RecordCard';
import type { PurchaseDraft } from '../../data/apiRepository';
import { emptyDraft } from '../../data/newPurchaseDraft';
import { PurchaseLayout } from '../../layouts/PurchaseLayout';
import { useOpenPage } from '../../navigation/useOpenPage';
import { formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
import { usePhotoScanner } from '../scanner/ScannerProvider';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { ProductEditorSheet } from '../shared/ProductEditorSheet';
import { ProductPicker, type ProductSelection } from '../shared/ProductPicker';
import { usePurchaseDraft } from './PurchaseDraftProvider';
import { PurchaseLineForm } from './PurchaseLineForm';
import { PurchaseValuation } from './PurchaseValuation';
export function PurchaseCards() {
  const drafts = usePurchaseDraft(),
    open = useOpenPage(),
    colors = usePalette();
  const { editing } = drafts.cardsUi;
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
  const setEditing = (editing: string) => drafts.updateCardsUi({ editing });
  const selectedRow = drafts.active.rows.find((row) => row.key === editing);
  function add(product: ProductSelection) {
    const row: PurchaseDraft = {
      ...emptyDraft(),
      key: Crypto.randomUUID(),
      included: true,
      productType: product.productType,
      tcg: product.tcg,
      language: (product.language ?? 'fr') as PurchaseDraft['language'],
      name: product.name,
      series: product.series,
      identifier: product.number,
      catalogueReference: product.reference,
      catalogueImageUrl: product.image ?? '',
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
            title={row.name.trim() || 'Article à compléter'}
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
  return (
    <PurchaseLayout
      id="purchaseCards"
      scrollRef={scroll}
      actions={
        <Button isDisabled={!drafts.active.rows.length} onPress={() => open('purchaseReview')}>
          <Button.Label>Vérifier le rachat</Button.Label>
        </Button>
      }
    >
      <ProductPicker
        key={drafts.active.id}
        onSelect={add}
        scanner={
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
      {rowsSection}
      <ProductEditorSheet
        visible={!!selectedRow}
        title="Article du rachat"
        onClose={() => setEditing('')}
      >
        {selectedRow && (
          <PurchaseLineForm
            key={selectedRow.key}
            row={selectedRow}
            rowCount={drafts.active.rows.length}
            onQuantity={(quantity) =>
              drafts.setRows((rows) =>
                expandPurchaseQuantity(rows, selectedRow.key, quantity, () => Crypto.randomUUID()),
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
      </ProductEditorSheet>
    </PurchaseLayout>
  );
}
