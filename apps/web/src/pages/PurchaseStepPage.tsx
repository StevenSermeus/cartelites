import { Button } from '../components/ui/button';
import { Navigate } from 'react-router';
import { pages, type PageId } from '@tcg-marge/navigation';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import { PurchaseContactStep } from '../features/purchases/PurchaseContactStep';
import { PurchaseCardsStep } from '../features/purchases/PurchaseCardsStep';
import { PurchaseReviewStep } from '../features/purchases/PurchaseReviewStep';
import { useOperation } from '../hooks/useOperation';
export function PurchaseStepPage({ id }: { id: PageId }) {
  const { draft, error, recover } = usePurchaseDraft(),
    operation = useOperation(`purchase:${draft.id}`);
  if ((operation.frozen || draft.submittedPayload) && id !== 'purchaseReview')
    return <Navigate to="/admin/purchases/new/review" replace />;
  if (id !== 'purchaseContact' && !draft.sellerId)
    return <Navigate to="/admin/purchases/new/contact" replace />;
  return (
    <>
      <PageHeading title={pages[id].title} description={pages[id].description} />
      <LoadState error={error} />
      {error && (
        <Button variant="outline" onClick={recover}>
          Sauvegarder et conserver une copie des données précédentes
        </Button>
      )}
      {id === 'purchaseContact' ? (
        <PurchaseContactStep />
      ) : id === 'purchaseCards' ? (
        <PurchaseCardsStep />
      ) : (
        <PurchaseReviewStep />
      )}
    </>
  );
}
