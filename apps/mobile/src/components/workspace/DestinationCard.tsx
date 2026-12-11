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
        {
          backgroundColor: pressed ? colors.selected : colors.card,
          borderColor: colors.hairline,
        },
      ]}
    >
      <View style={[styles.icon, { backgroundColor: colors.selected }]}>
        <Icon size={20} color={colors.primary} />
      </View>
      <View style={styles.words}>
        <Text style={[styles.title, { color: colors.foreground }]}>{page.title}</Text>
        <Text numberOfLines={2} style={[styles.description, { color: colors.muted }]}>
          {page.description}
        </Text>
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
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 18,
    minHeight: 72,
  },
  icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  words: { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '600' },
  description: { fontSize: 13, lineHeight: 18 },
});
