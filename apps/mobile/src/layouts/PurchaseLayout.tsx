import { usePurchaseDraft, purchaseEntry } from '../features/purchases/PurchaseDraftProvider';
import { purchaseEntriesTotal } from '../../../../packages/domain/src/purchaseEntry';
import { formatShopMoney } from '../theme/shopFormatting';
import type { ReactNode, Ref, ComponentRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { purchaseSteps, type PageId } from '@tcg-marge/navigation';
import { ScreenLayout } from './ScreenLayout';
import { useOpenPage } from '../navigation/useOpenPage';
import { usePalette } from '../theme/usePalette';
export function PurchaseLayout({
  id,
  search,
  children,
  actions,
  scrollRef,
}: {
  id: PageId;
  search?: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  scrollRef?: Ref<ComponentRef<typeof ScrollView>>;
}) {
  const drafts = usePurchaseDraft(),
    total = purchaseEntriesTotal(drafts.active.rows.map(purchaseEntry));
  const open = useOpenPage(),
    colors = usePalette();
  return (
    <ScreenLayout
      scrollRef={scrollRef}
      search={search}
      footer={
        <View style={styles.footer}>
          <Text style={{ color: colors.muted, fontSize: 12 }}>
            {drafts.active.rows.length} carte(s) ·{' '}
            {total === null ? 'Prix à compléter' : formatShopMoney(total / 100)} ·{' '}
            {drafts.error || (drafts.saving ? 'Sauvegarde…' : 'Brouillon sauvegardé')}
          </Text>
          {actions}
        </View>
      }
    >
      <View style={styles.steps}>
        {purchaseSteps.map((step, index) => (
          <Pressable
            key={step}
            onPress={() => open(step)}
            accessibilityRole="button"
            accessibilityState={{ selected: step === id }}
            accessibilityLabel={`Étape ${index + 1} : ${['Contact', 'Cartes et estimation', 'Vérification'][index]}`}
            style={[
              styles.step,
              {
                backgroundColor: step === id ? colors.surface : colors.background,
                borderColor: step === id ? colors.border : 'transparent',
              },
            ]}
          >
            <Text style={{ color: colors.foreground, fontWeight: step === id ? '700' : '400' }}>
              {index + 1}. {['Contact', 'Cartes', 'Vérifier'][index]}
            </Text>
          </Pressable>
        ))}
      </View>
      {children}
    </ScreenLayout>
  );
}
const styles = StyleSheet.create({
  steps: { flexDirection: 'row', gap: 4 },
  step: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    padding: 6,
    borderWidth: 1,
    borderRadius: 12,
  },
  footer: { gap: 12 },
});
