import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check, ChevronRight } from 'lucide-react-native';
import { usePalette } from '../../theme/usePalette';
/** Amounts and short states sit on the right; longer values wrap under the description. */
const inlineValue = (value?: string) => !!value && value.length <= 14;
export function RecordCard({
  title,
  description,
  value,
  onPress,
  leading,
  trailing,
  checked,
}: {
  leading?: ReactNode;
  trailing?: ReactNode;
  checked?: boolean;
  title: string;
  description?: string;
  value?: string;
  onPress?: () => void;
}) {
  const colors = usePalette(),
    inline = inlineValue(value);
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
        paddingVertical: 12,
        paddingHorizontal: 14,
        minHeight: 64,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: checked ? colors.primary : colors.hairline,
        backgroundColor: pressed || checked ? colors.selected : colors.card,
      })}
    >
      {checked !== undefined && (
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            borderWidth: 2,
            borderColor: checked ? colors.primary : colors.muted,
            backgroundColor: checked ? colors.primary : 'transparent',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {checked && <Check size={15} strokeWidth={3} color={colors.onPrimary} />}
        </View>
      )}
      {leading}
      <View style={{ flex: 1, gap: 3 }}>
        <Text
          numberOfLines={2}
          style={{ color: colors.foreground, fontWeight: '600', fontSize: 16 }}
        >
          {title}
        </Text>
        {description && (
          <Text numberOfLines={3} style={{ color: colors.muted, fontSize: 13, lineHeight: 18 }}>
            {description}
          </Text>
        )}
        {value && !inline && (
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 13 }}>{value}</Text>
        )}
      </View>
      {inline && (
        <Text style={{ color: colors.foreground, fontWeight: '700', fontSize: 15 }}>{value}</Text>
      )}
      {trailing}
      {onPress && checked === undefined && <ChevronRight color={colors.muted} size={18} />}
    </Pressable>
  );
}
