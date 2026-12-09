import { ActivityIndicator, Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { usePalette } from '../../theme/usePalette';
export function LoadState({
  loading,
  error,
  empty,
  retry,
}: {
  loading?: boolean;
  error?: string;
  empty?: string;
  retry?: () => void;
}) {
  const colors = usePalette();
  if (error)
    return (
      <View style={{ gap: 12, paddingVertical: 16 }}>
        <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
          {error}
        </Text>
        {retry && (
          <Button variant="secondary" onPress={retry}>
            <Button.Label>{'Réessayer'}</Button.Label>
          </Button>
        )}
      </View>
    );
  if (loading)
    return <ActivityIndicator accessibilityLabel="Chargement" color={colors.foreground} />;
  if (empty)
    return (
      <Text style={{ color: colors.muted, paddingVertical: 24, lineHeight: 23 }}>{empty}</Text>
    );
  return null;
}
