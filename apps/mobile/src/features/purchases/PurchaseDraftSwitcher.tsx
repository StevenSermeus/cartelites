import { Button } from 'heroui-native/button';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { RecordCard } from '../../components/workspace/RecordCard';
import { useFinancialOperation } from '../../hooks/useFinancialOperation';
import { useOpenPage } from '../../navigation/useOpenPage';
import { usePalette } from '../../theme/usePalette';
import { CatalogueThumbnail } from '../shared/CatalogueThumbnail';
import { ProductEditorSheet } from '../shared/ProductEditorSheet';
import { usePurchaseDraft } from './PurchaseDraftProvider';

export function PurchaseDraftSwitcher() {
  const drafts = usePurchaseDraft(),
    operation = useFinancialOperation('/purchases'),
    open = useOpenPage(),
    colors = usePalette();
  const [visible, setVisible] = useState(false);
  const disabled = !drafts.ready || !operation.ready || operation.frozen;
  return (
    <>
      <Button variant="secondary" onPress={() => setVisible(true)}>
        <Button.Label>Rachats en cours ({drafts.drafts.length})</Button.Label>
      </Button>
      <ProductEditorSheet
        visible={visible}
        title="Rachats en cours"
        onClose={() => setVisible(false)}
      >
        <View style={{ gap: 12 }}>
          <Text style={{ color: colors.muted }}>
            Chaque rachat conserve ses articles, ses prix et son vendeur sur cet appareil.
          </Text>
          {operation.frozen && (
            <Button
              onPress={() => {
                setVisible(false);
                open('purchaseReview');
              }}
            >
              <Button.Label>Terminer le rachat en attente de confirmation</Button.Label>
            </Button>
          )}
          <Button
            isDisabled={disabled}
            onPress={() => {
              drafts.start();
              setVisible(false);
              open('purchaseContact');
            }}
          >
            <Button.Label>Nouveau rachat en parallèle</Button.Label>
          </Button>
          {drafts.drafts.map((draft) => (
            <RecordCard
              key={draft.id}
              leading={
                <CatalogueThumbnail
                  image={draft.rows.find((row) => row.catalogueImageUrl)?.catalogueImageUrl}
                  name={draft.clientName || 'Rachat'}
                  size="small"
                />
              }
              title={draft.clientName || 'Vendeur à choisir'}
              description={`${draft.rows.length} article(s) · ${draft.date}`}
              value={draft.id === drafts.active.id ? 'En cours' : 'Reprendre'}
              onPress={() => {
                if (disabled) return;
                drafts.resume(draft.id);
                setVisible(false);
                open(draft.clientId ? 'purchaseCards' : 'purchaseContact');
              }}
            />
          ))}
        </View>
      </ProductEditorSheet>
    </>
  );
}
