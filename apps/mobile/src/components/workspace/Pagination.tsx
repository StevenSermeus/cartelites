import { Pressable, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
export function Pagination({
  page,
  hasPrevious,
  hasNext,
  previous,
  next,
  busy,
}: {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  previous: () => void;
  next: () => void;
  busy?: boolean;
}) {
  const colors = usePalette();
  if (page === 1 && !hasPrevious && !hasNext) return null;
  const step = (label: string, enabled: boolean, onPress: () => void, forward: boolean) => {
    const disabled = busy || !enabled,
      color = disabled ? colors.border : colors.foreground,
      Icon = forward ? ChevronRight : ChevronLeft;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: forward ? 'row-reverse' : 'row',
          alignItems: 'center',
          gap: 4,
          minHeight: 44,
          paddingHorizontal: 14,
          borderRadius: 22,
          backgroundColor: pressed ? colors.selected : colors.card,
          borderWidth: 1,
          borderColor: colors.hairline,
        })}
      >
        <Icon size={18} color={color} />
        <Text style={{ color, fontWeight: '600' }}>{label}</Text>
      </Pressable>
    );
  };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        marginTop: 4,
      }}
    >
      {step('Précédent', hasPrevious, previous, false)}
      <Text style={{ color: colors.muted, fontWeight: '600' }}>Page {page}</Text>
      {step('Suivant', hasNext, next, true)}
    </View>
  );
}
