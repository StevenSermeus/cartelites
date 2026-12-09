import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
export function RecordCard({
  title,
  description,
  value,
  onPress,
  leading,
  checked,
}: {
  leading?: ReactNode;
  checked?: boolean;
  title: string;
  description?: string;
  value?: string;
  onPress?: () => void;
}) {
  const colors = usePalette();
  return (
    <Pressable
      disabled={!onPress}
      accessibilityRole={checked !== undefined ? 'checkbox' : onPress ? 'button' : undefined}
      accessibilityState={checked !== undefined ? { checked } : undefined}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        minHeight: 44,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: pressed ? colors.selected : colors.surface,
      })}
    >
      {checked !== undefined && (
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 5,
            borderWidth: 2,
            borderColor: colors.foreground,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {checked && <Check size={18} color={colors.foreground} />}
        </View>
      )}
      {leading}
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ color: colors.foreground, fontWeight: '600', fontSize: 16 }}>{title}</Text>
        {description && <Text style={{ color: colors.muted, lineHeight: 20 }}>{description}</Text>}
        {value && <Text style={{ color: colors.foreground, fontWeight: '600' }}>{value}</Text>}
      </View>
      {onPress && checked === undefined && <ChevronRight color={colors.muted} size={20} />}
    </Pressable>
  );
}
