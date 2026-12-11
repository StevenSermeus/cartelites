import { Pressable, ScrollView, Text } from 'react-native';
import { usePalette } from '../../theme/usePalette';
/** One-tap presets for a percentage field; the field stays editable for other values. */
export function PercentChips({
  values,
  value,
  onChange,
  label,
}: {
  values: number[];
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const colors = usePalette(),
    current = Number(value.replace(',', '.'));
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8 }}
    >
      {values.map((preset) => {
        const selected = current === preset;
        return (
          <Pressable
            key={preset}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${preset} %`}
            accessibilityState={{ selected }}
            onPress={() => onChange(String(preset))}
            style={{
              minHeight: 36,
              minWidth: 56,
              paddingHorizontal: 12,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: selected ? colors.primary : colors.border,
              backgroundColor: selected ? colors.selected : colors.card,
            }}
          >
            <Text
              style={{
                color: selected ? colors.primary : colors.foreground,
                fontWeight: selected ? '700' : '500',
              }}
            >
              {preset} %
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
