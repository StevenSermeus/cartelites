import type { ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
export function SearchField({
  label,
  value,
  onChangeText,
  trailing,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  trailing?: ReactNode;
}) {
  const colors = usePalette();
  return (
    <View style={styles.row}>
      <View style={[styles.field, { backgroundColor: colors.card, borderColor: colors.hairline }]}>
        <Search size={18} color={colors.muted} />
        <TextInput
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor={colors.muted}
          value={value}
          onChangeText={onChangeText}
          autoCorrect={false}
          returnKeyType="search"
          keyboardAppearance={colors.dark ? 'dark' : 'light'}
          style={[styles.input, { color: colors.foreground }]}
        />
        {value.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Effacer la recherche"
            onPress={() => onChangeText('')}
            style={styles.clear}
          >
            <X size={18} color={colors.muted} />
          </Pressable>
        )}
      </View>
      {trailing}
    </View>
  );
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  field: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 14,
  },
  input: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 15 },
  clear: { minHeight: 48, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
});
