import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
/** iOS-style bar for full-screen editors: back on the left, title centred, optional action. */
export function SheetHeader({
  title,
  backLabel = 'Retour',
  onBack,
  action,
  disabled,
}: {
  title: string;
  backLabel?: string;
  onBack: () => void;
  action?: { label: string; onPress: () => void };
  disabled?: boolean;
}) {
  const colors = usePalette();
  return (
    <View style={[styles.root, { borderColor: colors.hairline }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={backLabel}
        disabled={disabled}
        onPress={onBack}
        style={styles.side}
      >
        <ChevronLeft size={24} color={colors.primary} />
        <Text numberOfLines={1} style={[styles.sideText, { color: colors.primary }]}>
          {backLabel}
        </Text>
      </Pressable>
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[styles.title, { color: colors.foreground }]}
      >
        {title}
      </Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          disabled={disabled}
          onPress={action.onPress}
          style={[styles.side, { justifyContent: 'flex-end' }]}
        >
          <Text style={[styles.sideText, { color: colors.primary, fontWeight: '600' }]}>
            {action.label}
          </Text>
        </Pressable>
      ) : (
        <View style={styles.side} />
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderBottomWidth: 1,
  },
  side: { width: 104, minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  sideText: { fontSize: 16 },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
});
