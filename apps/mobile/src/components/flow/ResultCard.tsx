import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePalette } from '../../theme/usePalette';
/** Highlighted outcome of a calculation: one headline amount and its breakdown. */
export function ResultCard({
  label,
  value,
  rows = [],
  note,
  children,
}: {
  label: string;
  value: string;
  rows?: [string, string][];
  note?: string;
  children?: ReactNode;
}) {
  const colors = usePalette();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.root, { backgroundColor: colors.selected, borderColor: colors.primary }]}
    >
      <Text style={[styles.label, { color: colors.primary }]}>{label.toUpperCase()}</Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.value, { color: colors.foreground }]}
      >
        {value}
      </Text>
      {rows.map(([rowLabel, rowValue]) => (
        <View key={rowLabel} style={styles.row}>
          <Text style={{ color: colors.muted, flex: 1 }}>{rowLabel}</Text>
          <Text style={{ color: colors.foreground, fontWeight: '600' }}>{rowValue}</Text>
        </View>
      ))}
      {!!note && <Text style={[styles.note, { color: colors.muted }]}>{note}</Text>}
      {children}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { borderRadius: 18, borderWidth: 1, padding: 16, gap: 6 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8 },
  value: { fontSize: 30, fontWeight: '700', letterSpacing: -0.8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  note: { fontSize: 12, lineHeight: 17, marginTop: 4 },
});
