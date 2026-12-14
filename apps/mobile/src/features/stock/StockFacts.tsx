import { Text, View } from 'react-native';
import type { Item } from '../../data/apiRepository';
import { usePalette } from '../../theme/usePalette';
import { formatShopMoney } from '../../theme/shopFormatting';

export function StockFacts({ item }: { item: Item }) {
  const colors = usePalette();
  const facts = [
    [
      'Disponibilité',
      (
        {
          available: 'Disponible',
          sold: 'Vendu',
          pending: 'En attente',
          cancelled: 'Annulé',
        } as Record<string, string>
      )[item.status] ?? item.status,
    ],
    [
      'Origine',
      item.exchangeId ? 'Échange' : (
        { purchase: 'Rachat', supplier: 'Fournisseur', consignment: 'Dépôt-vente' } as Record<
          string,
          string
        >
      )[item.origin ?? 'purchase'] ?? 'Non renseignée',
    ],
    ...(item.quantity != null ? [['Quantité actuelle', String(item.quantity)]] : []),
    ...(item.origin !== 'consignment'
      ? [
          [
            'Coût d’acquisition',
            item.origin === 'supplier'
              ? 'Selon les lots d’entrée'
              : item.purchasePriceCents == null
                ? 'Non renseigné'
                : formatShopMoney(item.purchasePriceCents / 100),
          ],
        ]
      : []),
    ...(item.exchangeId ? [['Valeur de trade du lot reçu', formatShopMoney((item.tradeValueCents ?? 0) / 100)]] : []),
    ['Catalogue', item.hiddenFromCatalogue ? 'Masqué' : 'Visible'],
  ];
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 16,
        padding: 16,
        backgroundColor: colors.surface,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      {facts.map(([label, value]) => (
        <View key={label} style={{ width: '45%', gap: 4 }}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>{label}</Text>
          <Text style={{ color: colors.foreground, fontSize: 15, fontWeight: '600' }}>{value}</Text>
        </View>
      ))}
    </View>
  );
}
