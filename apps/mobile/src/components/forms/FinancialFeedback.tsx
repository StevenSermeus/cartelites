import { View, Text } from 'react-native';
import { Button } from 'heroui-native/button';
import type { SubmittedAttempt } from '../../data/submittedAttempt';
import { usePalette } from '../../theme/usePalette';
export function FinancialFeedback({
  attempt,
  error,
  release,
}: {
  attempt?: SubmittedAttempt;
  error: string;
  release: () => Promise<void>;
}) {
  const colors = usePalette();
  return (
    <View style={{ gap: 10 }}>
      {!!error && (
        <Text accessibilityRole="alert" style={{ color: colors.foreground }}>
          {error}
        </Text>
      )}
      {attempt?.state === 'unknown' && (
        <Text style={{ color: colors.muted }}>
          La confirmation manque. Reprenez la même opération pour vérifier son résultat.
        </Text>
      )}
      {attempt?.state === 'rejected' && (
        <Button variant="secondary" onPress={() => void release().catch(() => {})}>
          <Button.Label>Corriger les informations après le refus</Button.Label>
        </Button>
      )}
    </View>
  );
}
