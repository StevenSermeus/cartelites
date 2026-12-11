import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { pages, pageLinks, type PageId } from '@tcg-marge/navigation';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { useOpenPage } from '../navigation/useOpenPage';
import { pageIcon } from '../navigation/icons';
import { useAuth } from '../providers/AuthProvider';
import { usePalette } from '../theme/usePalette';
export function MorePage({ id = 'more' }: { id?: 'more' }) {
  const colors = usePalette(),
    open = useOpenPage(),
    name = useAuth().shopName?.trim() || 'Cartélites';
  const links = pageLinks[id] ?? [],
    groups = [
      links.filter((target) => target !== 'settings'),
      links.filter((target) => target === 'settings'),
    ];
  return (
    <ScreenLayout>
      <View style={styles.profile}>
        <View
          style={[styles.avatar, { backgroundColor: colors.selected, borderColor: colors.primary }]}
        >
          <Text style={[styles.initial, { color: colors.primary }]}>
            {name.charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={[styles.name, { color: colors.foreground }]}>
            {name}
          </Text>
          <Text style={{ color: colors.muted }}>{pages[id].description}</Text>
        </View>
      </View>
      {groups
        .filter((group) => group.length)
        .map((group) => (
          <View
            key={group.join()}
            style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            {group.map((target: PageId, index) => {
              const Icon = pageIcon(target);
              return (
                <Pressable
                  key={target}
                  accessibilityRole="button"
                  accessibilityLabel={pages[target].title}
                  accessibilityHint={pages[target].description}
                  onPress={() => open(target)}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      borderColor: colors.border,
                      borderBottomWidth: index < group.length - 1 ? StyleSheet.hairlineWidth : 0,
                      backgroundColor: pressed ? colors.selected : 'transparent',
                    },
                  ]}
                >
                  <Icon size={20} color={colors.primary} />
                  <Text style={[styles.label, { color: colors.foreground }]}>
                    {pages[target].title}
                  </Text>
                  <ChevronRight size={18} color={colors.muted} />
                </Pressable>
              );
            })}
          </View>
        ))}
    </ScreenLayout>
  );
}
const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 6 },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { fontSize: 22, fontWeight: '700' },
  name: { fontSize: 18, fontWeight: '700' },
  group: { borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 54,
    paddingHorizontal: 16,
  },
  label: { flex: 1, fontSize: 16 },
});
