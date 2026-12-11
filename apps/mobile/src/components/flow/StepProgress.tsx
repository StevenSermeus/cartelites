import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
export function StepProgress({
  steps,
  current,
  onSelect,
}: {
  steps: readonly string[];
  current: number;
  onSelect?: (index: number) => void;
}) {
  const colors = usePalette();
  return (
    <View style={styles.root} accessibilityRole="tablist">
      {steps.map((label, index) => {
        const done = index < current,
          active = index === current;
        return (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={`Étape ${index + 1} sur ${steps.length} : ${label}`}
            disabled={!onSelect || active}
            onPress={() => onSelect?.(index)}
            style={styles.step}
          >
            <View style={styles.track}>
              <View
                style={[
                  styles.line,
                  {
                    backgroundColor:
                      index === 0 ? 'transparent' : done || active ? colors.primary : colors.border,
                  },
                ]}
              />
              <View
                style={[
                  styles.dot,
                  done || active
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : { backgroundColor: colors.card, borderColor: colors.border },
                ]}
              >
                {done ? (
                  <Check size={14} strokeWidth={3} color={colors.onPrimary} />
                ) : (
                  <Text
                    style={[styles.number, { color: active ? colors.onPrimary : colors.muted }]}
                  >
                    {index + 1}
                  </Text>
                )}
              </View>
              <View
                style={[
                  styles.line,
                  {
                    backgroundColor:
                      index === steps.length - 1
                        ? 'transparent'
                        : done
                          ? colors.primary
                          : colors.border,
                  },
                ]}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: active ? colors.foreground : colors.muted,
                  fontWeight: active ? '700' : '500',
                },
              ]}
            >
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
const styles = StyleSheet.create({
  root: { flexDirection: 'row', paddingVertical: 6 },
  step: { flex: 1, alignItems: 'center', gap: 6, minHeight: 52 },
  track: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  line: { flex: 1, height: 2 },
  dot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  number: { fontSize: 13, fontWeight: '700' },
  label: { fontSize: 12 },
});
