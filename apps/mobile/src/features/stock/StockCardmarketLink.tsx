import { Button } from 'heroui-native/button';
import { ExternalLink } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, Linking } from 'react-native';
import {
  type CardmarketStockItem,
  hasCardmarketLink,
  stockCardmarketUrl,
} from '../../../../../packages/domain/src/cardmarketLinks';
import { resolveCardmarketProduct } from '../scanner/cardmarketLink';
import { usePalette } from '../../theme/usePalette';

type Props = { item: CardmarketStockItem & { series?: string }; compact?: boolean };

/** Resolves the mapped product on tap so stock lists never fan out catalogue requests. */
export function StockCardmarketLink({ item, compact = false }: Props) {
  const colors = usePalette();
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  if (!hasCardmarketLink(item)) return null;
  async function open() {
    if (busy) return;
    setBusy(true);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const product =
        (item.productType ?? 'card') === 'card' && item.catalogueReference
          ? await resolveCardmarketProduct(
              {
                reference: item.catalogueReference,
                name: item.name,
                setName: item.series ?? '',
                printedNumber: item.identifier ?? '',
              },
              controller.signal,
            ).catch(() => null)
          : null;
      if (mounted.current)
        await Linking.openURL(stockCardmarketUrl(item, product?.product ?? null));
    } catch {
      Alert.alert('Cardmarket indisponible', 'Impossible d’ouvrir le navigateur. Réessayez.');
    } finally {
      clearTimeout(timeout);
      if (mounted.current) setBusy(false);
    }
  }
  return compact ? (
    <Button
      isIconOnly
      variant="ghost"
      isDisabled={busy}
      accessibilityLabel={`Ouvrir ${item.name} sur Cardmarket`}
      onPress={() => void open()}
    >
      <ExternalLink size={18} color={colors.primary} />
    </Button>
  ) : (
    <Button variant="secondary" isDisabled={busy} onPress={() => void open()}>
      <ExternalLink size={18} color={colors.foreground} />
      <Button.Label>{busy ? 'Recherche du lien Cardmarket…' : 'Voir sur Cardmarket'}</Button.Label>
    </Button>
  );
}
