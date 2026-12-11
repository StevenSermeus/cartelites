import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePalette } from '../../theme/usePalette';
/** Set under a segmented control, which already names the page. */
export const CompactHeadings = createContext(false);
export function PageHeading({ title, description }: { title: string; description: string }) {
  const colors = usePalette(),
    compact = useContext(CompactHeadings);
  return (
    <View style={styles.root}>
      <Text
        accessibilityRole="header"
        style={[styles.title, compact && styles.compactTitle, { color: colors.foreground }]}
      >
        {title}
      </Text>
      <Text style={[styles.description, { color: colors.muted }]}>{description}</Text>
    </View>
  );
}
/** Small caps label that groups the cards below it on a page. */
export function SectionTitle({ label, action }: { label: string; action?: ReactNode }) {
  const colors = usePalette();
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionLabel, { color: colors.muted }]}>
        {label.toUpperCase()}
      </Text>
      {action}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { gap: 4, paddingTop: 4, paddingBottom: 2 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.6 },
  compactTitle: { fontSize: 18, letterSpacing: -0.2 },
  description: { fontSize: 14, lineHeight: 19 },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  sectionLabel: { fontSize: 12, fontWeight: '600', letterSpacing: 0.8 },
});
