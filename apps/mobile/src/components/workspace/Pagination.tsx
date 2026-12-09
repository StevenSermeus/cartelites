import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { usePalette } from '../../theme/usePalette';
export function Pagination({
  page,
  hasPrevious,
  hasNext,
  previous,
  next,
  busy,
}: {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  previous: () => void;
  next: () => void;
  busy?: boolean;
}) {
  const colors = usePalette();
  if (page === 1 && !hasPrevious && !hasNext) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <Button variant="secondary" isDisabled={busy || !hasPrevious} onPress={previous}>
        <Button.Label>{'Précédent'}</Button.Label>
      </Button>
      <Text style={{ color: colors.muted }}>Page {page}</Text>
      <Button variant="secondary" isDisabled={busy || !hasNext} onPress={next}>
        <Button.Label>{'Suivant'}</Button.Label>
      </Button>
    </View>
  );
}
