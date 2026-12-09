import { Text, View, type TextInputProps } from 'react-native';
import { Input } from 'heroui-native/input';
import { usePalette } from '../../theme/usePalette';
export function FormField({ label, ...props }: TextInputProps & { label: string }) {
  const colors = usePalette();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.foreground, fontWeight: '500' }}>{label}</Text>
      <Input accessibilityLabel={label} {...props} />
    </View>
  );
}
