import { Minus, Plus } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import type { Item } from '../../data/apiRepository';
import { usePalette } from '../../theme/usePalette';
import { formatShopMoney } from '../../theme/shopFormatting';
import { ItemThumbnail } from '../shared/ItemThumbnail';
import { BasketQuantityControl } from './BasketQuantityControl';

/** Selection never adds a row or changes the space reserved for actions. */
export function SaleStockItem({
  item,
  quantity,
  maximum,
  disabled,
  onChange,
}: {
  item: Item;
  quantity?: string;
  maximum: number;
  disabled: boolean;
  onChange: (delta: 1 | -1) => void;
}) {
  const colors = usePalette();
  const selected = quantity !== undefined;
  const single = maximum <= 1;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: selected ? colors.foreground : colors.border,
        backgroundColor: colors.surface,
      }}
    >
      <ItemThumbnail item={item} style={{ width: 48, height: 66, borderRadius: 8 }} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: colors.foreground, fontWeight: '600', fontSize: 16 }}>
          {item.name}
        </Text>
        <Text style={{ color: colors.muted, lineHeight: 20 }}>
          {[item.series, `${maximum} disponible${maximum > 1 ? 's' : ''}`]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <Text style={{ color: colors.foreground, fontWeight: '600' }}>
          {item.askingPriceCents == null
            ? 'Prix à définir'
            : formatShopMoney(item.askingPriceCents / 100)}
        </Text>
      </View>
      {single ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${selected ? 'Retirer du panier' : 'Ajouter au panier'} : ${item.name}`}
          accessibilityState={{ disabled: disabled || (!selected && maximum === 0), selected }}
          disabled={disabled || (!selected && maximum === 0)}
          onPress={() => onChange(selected ? -1 : 1)}
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: selected ? colors.selected : colors.surface,
            opacity: disabled || (!selected && maximum === 0) ? 0.4 : 1,
          }}
        >
          {selected ? (
            <Minus color={colors.foreground} size={22} />
          ) : (
            <Plus color={colors.foreground} size={22} />
          )}
        </Pressable>
      ) : (
        <BasketQuantityControl
          compact
          disabled={disabled}
          name={item.name}
          selected={selected}
          value={quantity}
          maximum={maximum}
          onChange={onChange}
        />
      )}
    </View>
  );
}
