import { PurchaseDraftSwitcher } from '../features/purchases/PurchaseDraftSwitcher';
import { usePurchaseDraft, purchaseEntry } from '../features/purchases/PurchaseDraftProvider';
import { purchaseEntriesTotal } from '../../../../packages/domain/src/purchaseEntry';
import { formatShopMoney } from '../theme/shopFormatting';
import type { ReactNode, Ref, ComponentRef } from 'react';
import { View, type ScrollView } from 'react-native';
import { purchaseSteps, type PageId } from '@tcg-marge/navigation';
import { ScreenLayout } from './ScreenLayout';
import { useOpenPage } from '../navigation/useOpenPage';
import { StepProgress } from '../components/flow/StepProgress';
import { FlowFooter } from '../components/flow/FlowFooter';
const stepLabels = ['Vendeur', 'Articles', 'Vérifier'];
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
    rows = drafts.active.rows,
    total = purchaseEntriesTotal(rows.map(purchaseEntry)),
    open = useOpenPage(),
    current = purchaseSteps.indexOf(id);
  return (
    <ScreenLayout
      scrollRef={scrollRef}
      search={
        <View style={{ gap: 8 }}>
          <PurchaseDraftSwitcher />
          <StepProgress
            steps={stepLabels}
            current={current}
            onSelect={(index) => open(purchaseSteps[index])}
          />
          {search}
        </View>
      }
      footer={
        <FlowFooter
          summary={[
            { label: 'Articles', value: String(rows.length) },
            {
              label: 'À verser',
              value: !rows.length
                ? '—'
                : total === null
                  ? 'À compléter'
                  : formatShopMoney(total / 100),
              strong: true,
            },
          ]}
          status={
            drafts.error ||
            (drafts.saving ? 'Sauvegarde…' : 'Brouillon sauvegardé sur cet appareil')
          }
        >
          {actions}
        </FlowFooter>
      }
    >
      {children}
    </ScreenLayout>
  );
}
