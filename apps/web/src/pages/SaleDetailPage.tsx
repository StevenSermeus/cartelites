import { ActivityBackLink } from '../components/workspace/ActivityBackLink';
import '../features/sales/sale-detail.css';
import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import { useAuth } from '../providers/AuthProvider';
import { useResource } from '../hooks/useResource';
import { useOperation } from '../hooks/useOperation';
import type { Sale } from '../models';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { OperationFeedback } from '../components/forms/OperationFeedback';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/ui/dialog';
import {
  SalePaymentEditor,
  newPaymentDraft,
  paymentPayload,
  paymentStatusLabel,
} from '../features/sales/SalePaymentEditor';
import { SalePaymentHistory } from '../features/sales/SalePaymentHistory';
import { SaleTickets } from '../features/sales/SaleTickets';
import { formatMoney, formatDate, shopDateInput } from '../shopFormat';
export function SaleDetailPage() {
  const { id = '' } = useParams();
  return <SaleDetail key={id} id={id} />;
}
function SaleDetail({ id }: { id: string }) {
  const location = useLocation();
  const historySearch = typeof location.state?.historySearch === 'string' ? location.state.historySearch : '';
  const { request } = useAuth(),
    data = useResource<Sale>(`/sales/${encodeURIComponent(id)}`),
    operation = useOperation(`sale-edit:${id}`);
  const [dialog, setDialog] = useState<'payment' | 'cancel' | null>(
      operation.current?.path === '/sales/cancel' ? 'cancel' : operation.current ? 'payment' : null,
    ),
    [payment, setPayment] = useState(newPaymentDraft),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  async function submit() {
    setError('');
    try {
      if (!data.data) return;
      const path = dialog === 'cancel' ? '/sales/cancel' : '/sales/payment';
      const value = operation.current
        ? JSON.parse(operation.current.body)
        : dialog === 'cancel'
          ? { saleId: id }
          : { saleId: id, ...paymentPayload(payment, data.data.salePriceCents).payment };
      const result = await operation.submit(path, value);
      if (result) {
        operation.release();
        setDialog(null);
        data.reload();
        setRevision((value) => value + 1);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Modification impossible.');
    }
  }
  const sale = data.data;
  return (
    <>
      <ActivityBackLink fallback={`/admin/sales/history${historySearch ? `?${historySearch}` : ''}`}>← Historique des ventes</ActivityBackLink>
      <PageHeading
        title={sale?.itemName ?? 'Vente'}
        description={
          sale
            ? `${formatDate(sale.occurredAt)} · ${sale.status === 'cancelled' ? 'Annulée' : `Encaissement : ${paymentStatusLabel(sale)}`}`
            : 'Chargement du détail'
        }
      />
      <LoadState loading={data.loading} error={data.error} retry={data.reload} />
      {sale && (
        <>
          <section className="detail-panel sale-detail-summary">
            <span className="sale-reference" title={id}>Réf. {id.slice(-8)}</span>
            <div className="sale-detail-overview">
              <div>
                <span className="sale-detail-caption">Montant de la vente</span>
                <strong className="sale-detail-amount">{formatMoney(sale.salePriceCents)}</strong>
              </div>
              <dl>
                <div>
                  <dt>Client</dt>
                  <dd>{sale.customerName || 'Non renseigné'}</dd>
                </div>
                <div>
                  <dt>Quantité</dt>
                  <dd>{sale.quantity ?? 1} article{(sale.quantity ?? 1) > 1 ? 's' : ''}</dd>
                </div>
              </dl>
            </div>
            <Link to={`/admin/stock/${encodeURIComponent(sale.itemId)}`}>
              Voir l’article et sa traçabilité
            </Link>
            {sale.origin === 'consignment' && (
              <p>
                Commission :{' '}
                {sale.commissionCents == null
                  ? 'Non renseignée'
                  : formatMoney(sale.commissionCents)}{' '}
                · Part du déposant :{' '}
                {sale.depositorAmountCents == null
                  ? 'Non renseignée'
                  : formatMoney(sale.depositorAmountCents)}
              </p>
            )}
            <div className="sale-detail-tickets">
              <SaleTickets saleIds={[id]} request={request} />
            </div>
            {sale.status === 'active' && (
              <div className="actions">
                <Button
                  onClick={() => {
                    if (!operation.frozen)
                      setPayment(
                        sale.payment
                          ? {
                              mode:
                                sale.payment.cashCents === sale.salePriceCents
                                  ? 'cash'
                                  : sale.payment.cashCents === 0
                                    ? 'transfer'
                                    : 'mixed',
                              cash: (sale.payment.cashCents / 100).toFixed(2),
                              date: shopDateInput(new Date(sale.payment.receivedAt)),
                              reference: sale.payment.reference ?? '',
                            }
                          : newPaymentDraft(),
                      );
                    setDialog(operation.current?.path === '/sales/cancel' ? 'cancel' : 'payment');
                  }}
                >
                  Modifier l’encaissement
                </Button>
                <Button
                  variant="ghost"
                  className="text-destructive"
                  disabled={operation.frozen}
                  onClick={() => setDialog('cancel')}
                >
                  Annuler la vente
                </Button>
              </div>
            )}
          </section>
          <div className="sale-detail-history">
            <SalePaymentHistory key={`${id}:${revision}`} saleId={id} request={request} />
          </div>
        </>
      )}
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open && !operation.busy) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {dialog === 'cancel' ? 'Annuler cette vente ?' : 'Encaissement de la vente'}
          </DialogTitle>
          <DialogDescription>
            {dialog === 'cancel'
              ? 'L’article retournera en stock. L’historique sera conservé. Cette action ne rembourse pas le client.'
              : 'La correction conserve l’encaissement précédent dans l’historique.'}
          </DialogDescription>
          {sale && (
            <div className="sale-detail-dialog-context">
              <strong>{sale.itemName} · Réf. {id.slice(-8)}</strong>
              <span>
                {formatMoney(sale.salePriceCents)} · {sale.quantity ?? 1} article{(sale.quantity ?? 1) > 1 ? 's' : ''}
              </span>
              <span>Client : {sale.customerName || 'Non renseigné'}</span>
            </div>
          )}
          {dialog === 'payment' && (
            <SalePaymentEditor
              value={payment}
              onChange={setPayment}
              totalCents={sale?.salePriceCents ?? 0}
              allowPending={false}
              disabled={operation.frozen}
            />
          )}
          <LoadState error={error} />
          <OperationFeedback
            error={operation.error}
            state={operation.state}
            release={operation.release}
          />
          <Button variant={dialog === 'cancel' ? 'destructive' : 'default'} disabled={operation.busy || !sale} onClick={() => void submit()}>
            {operation.busy
              ? 'Enregistrement…'
              : operation.state === 'unknown'
                ? 'Reprendre la même opération'
                : dialog === 'cancel'
                  ? 'Confirmer l’annulation'
                  : 'Enregistrer l’encaissement'}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
