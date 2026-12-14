import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { catalogLanguageName } from '../../../../../packages/domain/src/localCatalog';
import type { Item } from '../../data/apiRepository';
import { formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
import { ItemThumbnail } from './ItemThumbnail';

/** Shared stock presentation for sales and exchanges; actions belong to each operation. */
export function StockItemCard({
  item,
  selected = false,
  available,
  children,
}: {
  item: Item;
  selected?: boolean;
  available: number;
  children: ReactNode;
}) {
  const colors = usePalette();
  const attributes = [
    item.productType === 'sealed' ? 'Scellé' : item.productType === 'other' ? 'Autre' : undefined,
    item.language && catalogLanguageName(item.language),
    item.condition,
    [item.gradingCompany, item.gradingGrade].filter(Boolean).join(' '),
  ].filter(Boolean);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.hairline,
        backgroundColor: colors.card,
      }}
    >
      <ItemThumbnail item={item} style={{ width: 72, height: 100, borderRadius: 8 }} />
      <View style={{ flex: 1, gap: 5 }}>
        <Text
          numberOfLines={2}
          style={{ color: colors.foreground, fontWeight: '700', fontSize: 16 }}
        >
          {item.name}
        </Text>
        <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>
          {[item.series, item.identifier].filter(Boolean).join(' · ')}
        </Text>
        {!!attributes.length && (
          <Text style={{ color: colors.muted, fontSize: 12 }}>{attributes.join(' · ')}</Text>
        )}
        {!!(item.serialNumber || item.gradingCertificate) && (
          <Text numberOfLines={1} style={{ color: colors.muted, fontSize: 12 }}>
            {item.serialNumber
              ? `Réf. ${item.serialNumber}`
              : `Certificat ${item.gradingCertificate}`}
          </Text>
        )}
        <Text style={{ color: colors.foreground, fontWeight: '700', fontSize: 15 }}>
          {item.askingPriceCents == null
            ? 'Prix à définir'
            : formatShopMoney(item.askingPriceCents / 100)}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12 }}>
          {available} disponible{available > 1 ? 's' : ''}
        </Text>
      </View>
      {children}
    </View>
  );
}
