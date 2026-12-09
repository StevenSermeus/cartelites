import { Link, useNavigate, useSearchParams, useParams } from 'react-router';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import { useItemUpload } from '../hooks/useItemUpload';
import { API } from '../realtime';
import type { Client } from '../models';
import ConsignmentsWorkspace from '../features/consignments/ConsignmentsWorkspace';
import { PageHeading } from '../components/workspace/PageHeading';
import { Button } from '../components/ui/button';
import { consignmentHistoryPath } from '../features/consignments/historyFilter';
import { pages } from '@tcg-marge/navigation';
export function DepositsPage({ id = 'deposits' }: { id?: 'deposits' | 'newDeposit' | 'payouts' }) {
  const { request } = useAuth(),
    navigate = useNavigate(),
    upload = useItemUpload(),
    [params, setParams] = useSearchParams(),
    { depositId } = useParams();
  const clients = useReadPage<Client>(request, '/sellers', {}, true);
  return (
    <>
      <PageHeading title={pages[id].title} description={pages[id].description}>
        {id !== 'newDeposit' && (
          <Button asChild>
            <Link
              to={
                params.get('sellerId')
                  ? `/admin/consignments/new?sellerId=${encodeURIComponent(params.get('sellerId')!)}`
                  : '/admin/consignments/new'
              }
            >
              Nouveau dépôt
            </Link>
          </Button>
        )}
        {id !== 'payouts' && (
          <Button asChild variant="outline">
            <Link to="/admin/consignments/payouts">Reversements</Link>
          </Button>
        )}
        {id !== 'deposits' && (
          <Button asChild variant="outline">
            <Link to={consignmentHistoryPath(null, params)}>
              {params.has('sellerId') ? 'Retour aux dépôts du contact' : 'Tous les dépôts'}
            </Link>
          </Button>
        )}
      </PageHeading>
      <div
        className={`feature-surface${id === 'newDeposit' ? ' deposit-creation-surface' : id === 'deposits' ? ' deposit-history-surface' : ''}`}
      >
        <ConsignmentsWorkspace
          key={id}
          initialDetailId={depositId}
          initialSellerId={params.get('sellerId') ?? ''}
          onDetailChange={(detail) => navigate(consignmentHistoryPath(detail, params))}
          onClearSellerScope={() => {
            const next = new URLSearchParams(params);
            next.delete('sellerId');
            setParams(next);
          }}
          clients={clients.items}
          request={request}
          upload={upload}
          apiBase={API}
          active
          view={id === 'newDeposit' ? 'new' : id === 'payouts' ? 'payouts' : 'history'}
          onCreateClient={() => navigate('/admin/clients')}
          onChanged={async () => {
            clients.reload();
          }}
        />
      </div>
    </>
  );
}
