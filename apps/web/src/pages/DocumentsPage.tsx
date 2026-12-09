import DocumentsWorkspace from '../features/documents/DocumentsWorkspace';
import { useAuth } from '../providers/AuthProvider';
import { PageHeading } from '../components/workspace/PageHeading';
export function DocumentsPage({ id: _id }: { id?: 'documents' }) {
  const { request } = useAuth();
  return (
    <>
      <PageHeading
        title="Documents"
        description="Retrouvez vos justificatifs, signatures et envois."
      />
      <div className="feature-surface">
        <DocumentsWorkspace request={request} />
      </div>
    </>
  );
}
