import { Pressable, StyleSheet, Text, View } from 'react-native';
import { usePalette } from '../../theme/usePalette';
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (id: T) => void;
}) {
  const colors = usePalette();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.root, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Pressable
            key={option.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => !selected && onChange(option.id)}
            style={[styles.segment, selected && { backgroundColor: colors.primary }]}
          >
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              style={[
                styles.label,
                selected
                  ? { color: colors.onPrimary, fontWeight: '700' }
                  : { color: colors.muted, fontWeight: '500' },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flexDirection: 'row', padding: 4, borderRadius: 14, borderWidth: 1, gap: 4 },
  segment: {
    flex: 1,
    minHeight: 36,
    paddingHorizontal: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 13 },
});
