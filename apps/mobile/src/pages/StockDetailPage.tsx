import {
  labelStatus,
  labelStatusText,
  tracksLabel,
} from '../../../../packages/domain/src/cardLabels';
import { conditionLabel, languageLabel } from '../../../../packages/domain/src/productLabels';
import { StockFacts } from '../features/stock/StockFacts';
import { FormSection } from '../components/forms/FormSection';
import { Pencil, QrCode } from 'lucide-react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import type { Item } from '../data/apiRepository';
import { useResource } from '../hooks/useResource';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { ProductEditor } from '../features/stock/ProductEditor';
import { StockTraceability } from '../features/stock/StockTraceability';
import { MarketPricePanel } from '../features/stock/MarketPricePanel';
import { StockCardmarketLink } from '../features/stock/StockCardmarketLink';
import { InventoryManager } from '../features/inventory/InventoryManager';
import { ItemThumbnail } from '../features/shared/ItemThumbnail';
import { ShareCardSheet, LabelStatus, LabelPrintSheet } from '../features/labels/CardLabels';
import { usePalette } from '../theme/usePalette';
import { formatShopMoney } from '../theme/shopFormatting';
import { useCart } from '../features/sales/CartProvider';
import { useFinancialOperation } from '../hooks/useFinancialOperation';
export function StockDetailPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'StockDetail'>) {
  const { id } = route.params,
    data = useResource<{ item: Item }>(`/stock/${encodeURIComponent(id)}/lots`),
    [editing, setEditing] = useState(false),
    [share, setShare] = useState(false),
    [printing, setPrinting] = useState(false),
    [notice, setNotice] = useState(''),
    colors = usePalette(),
    cart = useCart(),
    sale = useFinancialOperation('/sales/bulk');
  const item = data.data?.item;
  return (
    <ScreenLayout>
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {item && (
        <>
          <PageHeading
            title={item.name}
            description={[
              item.series,
              item.identifier,
              languageLabel(item.language),
              conditionLabel(item.condition),
              `Réf. ${item.publicId || item._id.slice(-8)}`,
              [item.gradingCompany, item.gradingGrade?.replace('.', ',')].filter(Boolean).join(' '),
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <ItemThumbnail showSource item={item} style={{ width: '100%', height: 220 }} />
          <Text style={{ color: colors.foreground, fontSize: 24, fontWeight: '600' }}>
            {item.askingPriceCents == null
              ? 'Prix à définir'
              : formatShopMoney(item.askingPriceCents / 100)}
          </Text>
          <StockCardmarketLink item={item} />
          <StockFacts item={item} />
          {item.exchangeId && <Button variant="secondary" onPress={()=>navigation.navigate('exchanges',{id:item.exchangeId})}><Button.Label>Voir l’échange d’origine</Button.Label></Button>}
          {!!item.description && <Text style={{ color: colors.muted }}>{item.description}</Text>}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              variant="secondary"
              style={{ flex: 1 }}
              accessibilityLabel="Modifier l’article et les photos"
              onPress={() => setEditing(true)}
            >
              <Pencil size={18} color={colors.foreground} />
              <Button.Label>Modifier</Button.Label>
            </Button>
            <Button
              variant="secondary"
              style={{ flex: 1 }}
              accessibilityLabel="Partager et afficher le QR code"
              onPress={() => setShare(true)}
            >
              <QrCode size={18} color={colors.foreground} />
              <Button.Label>Partager</Button.Label>
            </Button>
          </View>
          <Button
            isDisabled={sale.frozen || !!cart.cart.confirmed || item.status !== 'available'}
            onPress={() => {
              cart.add(item);
              navigation.navigate('cart');
            }}
          >
            <Button.Label>Ajouter au panier et préparer la vente</Button.Label>
          </Button>
          <FormSection
            title="Étiquette"
            summary={
              tracksLabel(item) ? labelStatusText[labelStatus(item)] : 'Impression et réimpression'
            }
          >
            <LabelStatus item={item} />
            <Button
              variant="secondary"
              isDisabled={item.status !== 'available'}
              onPress={() => setPrinting(true)}
            >
              <Button.Label>Imprimer / réimprimer l’étiquette</Button.Label>
            </Button>
          </FormSection>
          {!!notice && <Text style={{ color: colors.foreground }}>{notice}</Text>}
          <StockTraceability
            item={item}
            revision={String(item.revision ?? item.productRevision ?? 0)}
          />
          <MarketPricePanel {...item} />
          <InventoryManager
            showEditorAction={false}
            item={item}
            onChanged={async () => {
              data.reload();
            }}
          />
          {editing && (
            <ProductEditor
              itemId={id}
              onClose={() => setEditing(false)}
              onChanged={async () => {
                data.reload();
              }}
            />
          )}
          {share && <ShareCardSheet item={item} onClose={() => setShare(false)} />}
          {printing && (
            <LabelPrintSheet
              print={{ mode: 'items', itemIds: [id] }}
              onClose={() => setPrinting(false)}
              onRecorded={(message) => {
                setNotice(message);
                data.reload();
              }}
            />
          )}
        </>
      )}
    </ScreenLayout>
  );
}
