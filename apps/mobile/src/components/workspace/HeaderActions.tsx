import { Pressable, View } from 'react-native';
import { ShoppingBag, Settings } from 'lucide-react-native';
import { useOpenPage } from '../../navigation/useOpenPage';
import { usePalette } from '../../theme/usePalette';
export function HeaderActions() {
  const open = useOpenPage(),
    colors = usePalette();
  return (
    <View style={{ flexDirection: 'row' }}>
      {(
        [
          { id: 'cart', label: 'Ouvrir le panier', Icon: ShoppingBag },
          { id: 'settings', label: 'Réglages', Icon: Settings },
        ] as const
      ).map(({ id, label, Icon }) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => open(id)}
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon size={21} color={colors.foreground} />
        </Pressable>
      ))}
    </View>
  );
}
