import { useAuth } from '../providers/AuthProvider';
import { InventoryOperations } from '../features/inventory/InventoryOperations';
import { PageHeading } from '../components/workspace/PageHeading';
export function InventoryPage() {
  const { request } = useAuth();
  const upload = async (
    target: { supplierReceiptId?: string; giftId?: string },
    file: File,
    operationId: string,
  ) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(target)) if (value) body.append(key, value);
    body.append('file', file);
    body.append('operationId', operationId);
    await request('/attachments', { method: 'POST', body });
  };
  return (
    <>
      <PageHeading
        title="Entrées et sorties"
        description="Réceptions fournisseur, dons, ouvertures et ajustements du stock."
      />
      <div className="feature-surface inventory-page-surface">
        <InventoryOperations request={request} upload={upload} onChanged={async () => {}} />
      </div>
    </>
  );
}
