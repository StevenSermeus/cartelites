import { View, StyleSheet, Pressable, TextInput } from 'react-native';
import { Search, X } from 'lucide-react-native';
import type { PageId } from '@tcg-marge/navigation';
import { usePageSearch } from '../../providers/SearchProvider';
import { usePalette } from '../../theme/usePalette';
export function PageSearch({ id, label }: { id: PageId; label: string }) {
  const { query, setQuery } = usePageSearch(id),
    colors = usePalette();
  return (
    <View style={[styles.root, { borderColor: colors.hairline, backgroundColor: colors.card }]}>
      <Search size={18} color={colors.muted} />
      <TextInput
        style={[styles.input, { color: colors.foreground }]}
        placeholderTextColor={colors.muted}
        underlineColorAndroid="transparent"
        accessibilityLabel={label}
        placeholder={label}
        value={query}
        onChangeText={setQuery}
        returnKeyType="search"
        autoCorrect={false}
      />
      {query.length > 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Effacer la recherche"
          onPress={() => setQuery('')}
          style={styles.clear}
        >
          <X size={20} color={colors.muted} />
        </Pressable>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 14,
    paddingLeft: 14,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    fontSize: 15,
    borderWidth: 0,
    backgroundColor: 'transparent',
  },
  clear: { minHeight: 48, minWidth: 44, alignItems: 'center', justifyContent: 'center' },
});
