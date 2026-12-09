import { StyleSheet, Text, View } from 'react-native';
import { usePalette } from '../../theme/usePalette';
export function PageHeading({ title, description }: { title: string; description: string }) {
  const colors = usePalette();
  return (
    <View style={styles.root}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>
        {title}
      </Text>
      <Text style={[styles.description, { color: colors.muted }]}>{description}</Text>
    </View>
  );
}
const styles = StyleSheet.create({
  root: { gap: 4 },
  title: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  description: { fontSize: 14, lineHeight: 19 },
});
