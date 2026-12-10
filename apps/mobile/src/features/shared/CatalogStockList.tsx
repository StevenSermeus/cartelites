import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import { catalog } from '../../data/catalogClient';
import type { CatalogStockPage } from '../../../../../packages/domain/src/localCatalog';
import { RecordCard } from '../../components/workspace/RecordCard';
import { LoadState } from '../../components/workspace/LoadState';
import { formatShopMoney } from '../../theme/shopFormatting';
import { usePalette } from '../../theme/usePalette';
export function CatalogStockList({ cardId, printingId }: { cardId: string; printingId?: string }) {
  const colors = usePalette();
  const [cursor, setCursor] = useState<string>(),
    [retry, setRetry] = useState(0);
  const [state, setState] = useState<{ page?: CatalogStockPage; busy: boolean; error?: string }>({
    busy: true,
  });
  useEffect(() => {
    let active = true;
    setState({ busy: true });
    void catalog
      .stock({ cardId, printingId, cursor, size: 12 })
      .then((page) => {
        if (active) setState({ page, busy: false });
      })
      .catch(() => {
        if (active) setState({ busy: false, error: 'Stock indisponible. Réessayez.' });
      });
    return () => {
      active = false;
    };
  }, [cardId, printingId, cursor, retry]);
  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header" style={{ fontWeight: '600', color: colors.foreground }}>
        En boutique{printingId ? ' · impression sélectionnée' : ''}
      </Text>
      <LoadState
        loading={state.busy}
        error={state.error}
        retry={() => setRetry((value) => value + 1)}
      />
      {state.page?.status === 'empty' && (
        <Text style={{ color: colors.foreground }}>Aucun exemplaire public disponible.</Text>
      )}
      {state.page?.items.map((item) => (
        <RecordCard
          key={item.id}
          title={item.name}
          description={[
            item.language,
            item.condition,
            item.gradingCompany,
            item.gradingGrade,
            `${item.quantity} disponible(s)`,
          ]
            .filter(Boolean)
            .join(' · ')}
          value={
            item.priceCents === undefined ? 'Prix sur demande' : formatShopMoney(item.priceCents)
          }
        />
      ))}
      {cursor && (
        <Button variant="secondary" onPress={() => setCursor(undefined)}>
          <Button.Label>Première page</Button.Label>
        </Button>
      )}
      {state.page?.nextCursor && (
        <Button variant="secondary" onPress={() => setCursor(state.page!.nextCursor!)}>
          <Button.Label>Stock suivant</Button.Label>
        </Button>
      )}
    </View>
  );
}
