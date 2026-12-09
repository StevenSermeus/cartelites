import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { pages, type PageId } from '@tcg-marge/navigation';
import { useOpenPage } from '../../navigation/useOpenPage';
import { pageIcon } from '../../navigation/icons';
import { usePalette } from '../../theme/usePalette';
export function DestinationCard({ id }: { id: PageId }) {
  const page = pages[id],
    open = useOpenPage(),
    Icon = pageIcon(id),
    colors = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={page.title}
      accessibilityHint={page.description}
      onPress={() => open(id)}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: pressed ? colors.selected : colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.background }]}>
        <Icon size={22} color={colors.foreground} />
      </View>
      <View style={styles.words}>
        <Text style={[styles.title, { color: colors.foreground }]}>{page.title}</Text>
        <Text style={[styles.description, { color: colors.muted }]}>{page.description}</Text>
      </View>
      <ChevronRight size={18} color={colors.muted} />
    </Pressable>
  );
}
const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 18,
    borderWidth: 1,
    borderRadius: 18,
    minHeight: 88,
  },
  icon: { padding: 10, borderRadius: 12 },
  words: { flex: 1, gap: 5 },
  title: { fontSize: 16, fontWeight: '600' },
  description: { fontSize: 13, lineHeight: 20 },
});
