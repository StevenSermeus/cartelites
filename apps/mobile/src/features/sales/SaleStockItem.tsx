import { Minus, Plus } from 'lucide-react-native';
import { Pressable } from 'react-native';
import type { Item } from '../../data/apiRepository';
import { usePalette } from '../../theme/usePalette';
import { StockItemCard } from '../shared/StockItemCard';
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
    <StockItemCard item={item} selected={selected} available={maximum}>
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
    </StockItemCard>
  );
}
