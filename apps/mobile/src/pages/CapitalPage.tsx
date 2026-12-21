import { useFocusEffect } from '@react-navigation/native';
import { useCallback } from 'react';
import { Text, View } from 'react-native';
import { LoadState } from '../components/workspace/LoadState';
import { useResource } from '../hooks/useResource';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { formatShopMoney } from '../theme/shopFormatting';
import { usePalette } from '../theme/usePalette';

type Summary = { stockValueCents?: number; impliedCapitalCents?: number };

export function CapitalPage() {
  const data = useResource<{ summary: Summary }>('/dashboard/summary'),
    colors = usePalette(),
    summary = data.data?.summary;
  useFocusEffect(
    useCallback(() => {
      data.reload();
    }, [data.reload]),
  );
  const rows: [string, number | undefined][] = [
    ['Capital de départ déduit', summary?.impliedCapitalCents],
    ['Stock actuel au coût', summary?.stockValueCents],
  ];
  return (
    <ScreenLayout>
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {summary && (
        <>
          {rows.map(([label, value]) => (
            <View
              key={label}
              style={{
                padding: 14,
                gap: 6,
                borderRadius: 18,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.hairline,
              }}
            >
              <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
              <Text style={{ color: colors.foreground, fontSize: 22, fontWeight: '700' }}>
                {value === undefined ? 'Indisponible' : formatShopMoney(value / 100)}
              </Text>
            </View>
          ))}
          <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 17 }}>
            Minimum apporté pour que le cash enregistré ne passe jamais sous zéro. Le détail complet
            est disponible sur le site.
          </Text>
        </>
      )}
    </ScreenLayout>
  );
}
