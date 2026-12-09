import { useEffect, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { Button } from 'heroui-native/button';
import type { CatalogueCard } from '@tcg-marge/domain';
import { usePalette } from '../../theme/usePalette';
import {
  cardmarketOfferFilters,
  cardmarketProductUrl,
  cardmarketSearchUrl,
  resolveCardmarketProduct,
  type CardmarketProduct,
} from './cardmarketLink';

/** Parent keys this component by exact catalogue identity to discard stale lookups. */
export function CardmarketButton({
  card,
  disabled,
  needsVariant,
  compact = false,
}: {
  card: CatalogueCard;
  disabled: boolean;
  needsVariant: boolean;
  compact?: boolean;
}) {
  const colors = usePalette();
  const [product, setProduct] = useState<CardmarketProduct | null>(null);
  const [loading, setLoading] = useState(!needsVariant);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    if (needsVariant) return;
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    void resolveCardmarketProduct(card, controller.signal)
      .then((value) => {
        if (active) setProduct(value);
      })
      .catch(() => {
        if (active) setUnavailable(true);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [card, needsVariant]);
  async function open(nameOnly = false) {
    try {
      await Linking.openURL(
        cardmarketOfferFilters(
          !nameOnly && product
            ? cardmarketProductUrl(product.product)
            : cardmarketSearchUrl(card, nameOnly),
          card.reference.printedLanguage,
        ),
      );
    } catch {
      Alert.alert('Cardmarket indisponible', 'Impossible d’ouvrir le navigateur. Réessayez.');
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <Button
        variant={compact ? 'ghost' : 'secondary'}
        isDisabled={disabled || loading || needsVariant}
        onPress={() => void open()}
      >
        <Button.Label>
          {needsVariant
            ? 'Choisissez une version pour Cardmarket'
            : loading
              ? 'Recherche du lien Cardmarket…'
              : product
                ? 'Voir sur Cardmarket ↗'
                : 'Rechercher sur Cardmarket ↗'}
        </Button.Label>
      </Button>
      {!compact && (
        <Text style={{ color: colors.muted, fontSize: 12 }}>
          {needsVariant
            ? 'Le lien suivra la version sélectionnée.'
            : loading
              ? 'Correspondance fournie par CardCorpus.'
              : product
                ? `${product.scope === 'variant' ? 'Produit associé à cette variante' : 'Produit associé à cette carte'} par CardCorpus. ${product.reverseHolo ? 'Version reverse holo : vérifiez la finition de l’offre.' : 'Vérifiez la langue et la finition de l’offre.'}`
                : unavailable
                  ? 'Lien direct indisponible. Recherche par nom et numéro en secours.'
                  : 'Aucun produit unique associé à cette sélection. Recherche par nom et numéro.'}
        </Text>
      )}
      {!compact && !loading && !needsVariant && (
        <Button variant="ghost" isDisabled={disabled} onPress={() => void open(true)}>
          <Button.Label>Rechercher par nom seul</Button.Label>
        </Button>
      )}
    </View>
  );
}
