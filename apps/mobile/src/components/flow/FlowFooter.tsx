import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePalette } from '../../theme/usePalette';
export type SummaryItem = { label: string; value: string; strong?: boolean };
/** Running totals above the primary action of a multi-step editor. */
export function FlowFooter({
  summary,
  status,
  children,
}: {
  summary: SummaryItem[];
  status?: string;
  children: ReactNode;
}) {
  const colors = usePalette();
  return (
    <View style={styles.root}>
      <View style={styles.summary} accessibilityLiveRegion="polite">
        {summary.map((item) => (
          <View key={item.label} style={styles.item}>
            <Text style={[styles.label, { color: colors.muted }]}>{item.label}</Text>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[
                styles.value,
                { color: item.strong ? colors.primary : colors.foreground },
                item.strong && styles.strong,
              ]}
            >
              {item.value}
            </Text>
          </View>
        ))}
      </View>
      {!!status && <Text style={[styles.status, { color: colors.muted }]}>{status}</Text>}
      {children}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { gap: 10 },
  summary: { flexDirection: 'row', gap: 12 },
  item: { flex: 1, gap: 2 },
  label: { fontSize: 11, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' },
  value: { fontSize: 16, fontWeight: '600' },
  strong: { fontSize: 18, fontWeight: '700' },
  status: { fontSize: 12 },
});
