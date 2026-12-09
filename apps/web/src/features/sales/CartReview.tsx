import { UsersRound } from 'lucide-react';
import { ClientPicker } from '../contacts/ClientPicker';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../../components/ui/dialog';
import { ItemThumbnail } from '../stock/ItemThumbnail';
import { API } from '../../realtime';
import './sales-workspace.css';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  saleEntriesTotal,
  saleEntryPayload,
  saleEntryDescription,
} from '../../../../../packages/domain/src/saleEntry';
import { useCart } from './CartProvider';
import { useOperation } from '../../hooks/useOperation';
import { useAuth } from '../../providers/AuthProvider';
import { SalePaymentEditor, paymentPayload } from './SalePaymentEditor';
import { SaleTickets } from './SaleTickets';
import { PageHeading } from '../../components/workspace/PageHeading';
import { LoadState } from '../../components/workspace/LoadState';
import { OperationFeedback } from '../../components/forms/OperationFeedback';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { formatMoney, shopDateInput, shopDateTimestamp } from '../../shopFormat';
export function CartReview() {
  const { cart, update, reset, error: storageError } = useCart(),
    { request } = useAuth(),
    operation = useOperation<{ ids: string[] }>(`sale:${cart.id}`),
    [error, setError] = useState(''),
    [choosingClient, setChoosingClient] = useState(false);
  const total = saleEntriesTotal(cart.rows),
    frozen = operation.frozen || !!cart.submitted;
  async function submit() {
    setError('');
    try {
      let payload = cart.submitted;
      if (!payload) {
        if (!cart.rows.length || total === null)
          throw new Error('Vérifiez les articles et leur prix.');
        const occurredAt = shopDateTimestamp(cart.date);
        if (!Number.isFinite(occurredAt) || shopDateInput(new Date(occurredAt)) !== cart.date)
          throw new Error('Date invalide.');
        payload = {
          operationId: cart.id,
          items: cart.rows.map(saleEntryPayload),
          customerName: cart.customerName?.trim() || undefined,
          occurredAt,
          ...paymentPayload(cart.payment, total),
        };
        update({ submitted: payload });
      }
      const result = await operation.submit('/sales/bulk', payload);
      if (result) {
        update({ submitted: payload, confirmed: result.ids });
        operation.release();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Vente non confirmée.');
    }
  }
  if (cart.confirmed)
    return (
      <>
        <PageHeading
          title="Vente enregistrée"
          description="Le stock et les encaissements ont été mis à jour."
        />
        <SaleTickets saleIds={cart.confirmed} request={request} />
        <div className="record-list">
          {cart.confirmed.map((id, index) => (
            <Link
              className="record-row"
              key={id}
              to={`/admin/sales/history/${encodeURIComponent(id)}`}
            >
              Voir la vente · {cart.rows[index]?.name ?? index + 1}
            </Link>
          ))}
        </div>
        <Button onClick={reset}>Préparer une autre vente</Button>
        <LoadState error={storageError} />
      </>
    );
  return (
    <>
      <PageHeading
        title="Panier"
        description="Vérifiez les quantités, les prix et le paiement avant de confirmer."
      >
        <Button asChild variant="outline">
          <Link to="/admin/sales">Ajouter des articles</Link>
        </Button>
      </PageHeading>
      <LoadState error={storageError} />
      <Dialog open={choosingClient && !frozen} onOpenChange={setChoosingClient}>
        <DialogContent className="sale-customer-dialog">
          <DialogTitle>Choisir un contact</DialogTitle>
          <DialogDescription>
            Reprenez le nom d’un contact dans cette vente. Vous pourrez le modifier dans le panier.
          </DialogDescription>
          <ClientPicker
            clients={[]}
            value=""
            request={request}
            label="Rechercher un contact"
            onChange={() => {}}
            onResolved={(client) => {
              update({ customerName: client.name });
              setChoosingClient(false);
            }}
          />
        </DialogContent>
      </Dialog>
      {!cart.rows.length && (
        <div className="detail-panel">
          <p>Votre panier est vide.</p>
          <Button asChild>
            <Link to="/admin/sales">Rechercher un article</Link>
          </Button>
          {storageError && (
            <Button variant="outline" onClick={reset}>
              Conserver une copie et créer un panier
            </Button>
          )}
        </div>
      )}
      {cart.rows.length > 0 && (
        <>
          <div className="sale-cart-summary cart-review-summary">
            <span>
              {cart.rows.length} article{cart.rows.length > 1 ? 's' : ''} ·{' '}
              <strong>{total === null ? 'Montants à corriger' : formatMoney(total)}</strong>
            </span>
            <Button asChild>
              <a href="#cart-payment">Paiement ↓</a>
            </Button>
          </div>
          <Button
            variant="outline"
            disabled={frozen || !cart.rows.length}
            onClick={() => {
              if (window.confirm('Vider le panier ?')) reset();
            }}
          >
            Vider le panier
          </Button>
          <fieldset className="form-stack cart-lines" disabled={frozen}>
            <label>
              Client (facultatif)
              <div className="sale-customer-field">
                <Input
                  maxLength={300}
                  placeholder="Nom du client pour cette vente"
                  value={cart.customerName ?? ''}
                  onChange={(event) => update({ customerName: event.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Utiliser le nom d’un contact"
                  title="Utiliser le nom d’un contact"
                  onClick={() => setChoosingClient(true)}
                >
                  <UsersRound size={20} aria-hidden />
                </Button>
              </div>
            </label>
            {cart.rows.map((row) => (
              <article key={row.itemId} className="detail-panel form-stack cart-line">
                <div className="cart-line-identity">
                  <ItemThumbnail
                    name={row.name}
                    catalogueImageUrl={row.details?.catalogueImageUrl}
                    photos={row.details?.photos}
                    apiBase={API}
                  />
                  <div>
                    <h2>{row.name}</h2>
                    <p>{saleEntryDescription(row)}</p>
                    <small>
                      Réf. {row.details?.publicId || row.itemId.slice(-8)}
                      {row.details?.purchaseReference
                        ? ` · Rachat ${row.details.purchaseReference}`
                        : ''}
                    </small>
                  </div>
                </div>
                <div className="form-grid">
                  <label>
                    Quantité
                    <Input
                      inputMode="numeric"
                      value={row.quantity}
                      onChange={(event) =>
                        update({
                          rows: cart.rows.map((value) =>
                            value.itemId === row.itemId
                              ? { ...value, quantity: event.target.value }
                              : value,
                          ),
                        })
                      }
                    />
                  </label>
                  <label>
                    Prix unitaire
                    <Input
                      inputMode="decimal"
                      value={row.unitPrice.replace('.', ',')}
                      onChange={(event) =>
                        update({
                          rows: cart.rows.map((value) =>
                            value.itemId === row.itemId
                              ? { ...value, unitPrice: event.target.value }
                              : value,
                          ),
                        })
                      }
                    />
                  </label>
                </div>
                <Button
                  variant="outline"
                  onClick={() =>
                    update({ rows: cart.rows.filter((value) => value.itemId !== row.itemId) })
                  }
                >
                  Retirer
                </Button>
              </article>
            ))}
            {cart.rows.length > 0 && (
              <label>
                Date de la vente
                <Input
                  type="date"
                  value={cart.date}
                  onChange={(event) => update({ date: event.target.value })}
                />
              </label>
            )}
          </fieldset>
        </>
      )}
      {cart.rows.length > 0 && (
        <>
          <p className="line-total">
            Total : <strong>{total === null ? 'Montants à corriger' : formatMoney(total)}</strong>
          </p>
          <div id="cart-payment" className="cart-payment-anchor">
            <SalePaymentEditor
              value={cart.payment}
              onChange={(payment) => update({ payment })}
              totalCents={total ?? 0}
              disabled={frozen}
            />
          </div>
          <LoadState error={error} />
          <OperationFeedback
            state={operation.state}
            error={operation.error}
            release={() => {
              operation.release();
              update({ submitted: undefined });
            }}
          />
          <Button disabled={operation.busy || total === null} onClick={() => void submit()}>
            {operation.busy
              ? 'Enregistrement…'
              : cart.submitted
                ? 'Reprendre la même vente'
                : 'Confirmer la vente'}
          </Button>
        </>
      )}
    </>
  );
}
