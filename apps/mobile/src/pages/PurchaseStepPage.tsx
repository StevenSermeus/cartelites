import { useIsFocused } from '@react-navigation/native';
import { useEffect } from 'react';
import type { PageId } from '@tcg-marge/navigation';
import { useOpenPage } from '../navigation/useOpenPage';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { LoadState } from '../components/workspace/LoadState';
import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import { PurchaseContact } from '../features/purchases/PurchaseContact';
import { PurchaseCards } from '../features/purchases/PurchaseCards';
import { PurchaseReview } from '../features/purchases/PurchaseReview';
import { useFinancialOperation } from '../hooks/useFinancialOperation';
export function PurchaseStepPage({ id }: { id: PageId }) {
  const focused = useIsFocused(),
    drafts = usePurchaseDraft(),
    operation = useFinancialOperation('/purchases'),
    open = useOpenPage();
  useEffect(() => {
    if (!focused) return;
    if (operation.attempt && id !== 'purchaseReview') open('purchaseReview');
    else if (drafts.ready && !drafts.active.clientId && id === 'purchaseCards')
      open('purchaseContact');
  }, [focused, operation.attempt, id, drafts.ready, drafts.active.clientId, open]);
  if (!drafts.ready)
    return (
      <ScreenLayout>
        <LoadState loading={!drafts.error} error={drafts.error} />
      </ScreenLayout>
    );
  if (operation.attempt && id !== 'purchaseReview')
    return (
      <ScreenLayout>
        <LoadState loading />
      </ScreenLayout>
    );
  return id === 'purchaseContact' ? (
    <PurchaseContact />
  ) : id === 'purchaseCards' ? (
    <PurchaseCards />
  ) : (
    <PurchaseReview />
  );
}
