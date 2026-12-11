import { ActivityIndicator, Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { CircleAlert, Inbox } from 'lucide-react-native';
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
  const box = {
    alignItems: 'center' as const,
    gap: 10,
    paddingVertical: 28,
    paddingHorizontal: 20,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.card,
  };
  if (error)
    return (
      <View style={box}>
        <CircleAlert size={26} color={colors.primary} />
        <Text
          accessibilityRole="alert"
          style={{ color: colors.foreground, textAlign: 'center', lineHeight: 21 }}
        >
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
    return (
      <ActivityIndicator
        accessibilityLabel="Chargement"
        color={colors.primary}
        style={{ paddingVertical: 24 }}
      />
    );
  if (empty)
    return (
      <View style={box}>
        <Inbox size={26} color={colors.muted} />
        <Text style={{ color: colors.muted, textAlign: 'center', lineHeight: 21 }}>{empty}</Text>
      </View>
    );
  return null;
}
