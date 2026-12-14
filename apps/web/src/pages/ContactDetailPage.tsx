import { ArrowRight } from 'lucide-react';
import { Link, useParams, useLocation } from 'react-router';
import { useState } from 'react';
import type { Client, Purchase } from '../models';
import { useResource } from '../hooks/useResource';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { Pagination } from '../components/workspace/Pagination';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { ContactForm } from '../features/contacts/ContactForm';
import { formatDate, formatMoney } from '../shopFormat';
export function ContactDetailPage() {
  const location = useLocation();
  const contactSearch =
    typeof location.state?.contactSearch === 'string' ? location.state.contactSearch : '';
  const { id = '' } = useParams(),
    { request } = useAuth();
  const contact = useResource<Client>(`/sellers/${encodeURIComponent(id)}`),
    [editing, setEditing] = useState(false);
  const purchases = useReadPage<Purchase>(request, '/purchases', { sellerId: id }, !!contact.data);
  return (
    <section className="contact-detail-page">
      <Link className="back-link" to={`/admin/clients${contactSearch ? `?${contactSearch}` : ''}`}>
        ← Tous les contacts
      </Link>
      <LoadState loading={contact.loading} error={contact.error} retry={contact.reload} />
      {contact.data && (
        <>
          <PageHeading title={contact.data.name} description="Coordonnées et opérations associées">
            <Button variant="outline" onClick={() => setEditing(true)}>
              Modifier
            </Button>
          </PageHeading>
          <dl className="facts contact-facts">
            <div><dt>Type de client</dt><dd>{contact.data.vatNumber ? `Entreprise · TVA ${contact.data.vatNumber}` : "Particulier"}</dd></div>
            <div>
              <dt>E-mail</dt>
              <dd style={{ overflowWrap: 'anywhere' }}>{contact.data.email || 'Non renseigné'}</dd>
            </div>
            <div>
              <dt>Téléphone</dt>
              <dd>{contact.data.phone || 'Non renseigné'}</dd>
            </div>
            <div>
              <dt>Adresse</dt>
              <dd style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-line' }}>
                {contact.data.address || 'Non renseignée'}
              </dd>
            </div>
          </dl>
          <div className="contact-channels">
            {contact.data.email && (
              <Button asChild variant="outline">
                <a href={`mailto:${contact.data.email}`}>Envoyer un e-mail</a>
              </Button>
            )}
            {contact.data.phone && (
              <Button asChild variant="outline">
                <a href={`tel:${contact.data.phone.replace(/[^+\d]/g, '')}`}>Appeler</a>
              </Button>
            )}
          </div>
          <div className="destination-grid">
            <Link
              className="destination-card"
              to={`/admin/purchases/new/contact?sellerId=${encodeURIComponent(id)}`}
            >
              <span>Nouveau rachat</span>
              <ArrowRight size={16} aria-hidden />
            </Link>
            <Link
              className="destination-card"
              to={`/admin/consignments?sellerId=${encodeURIComponent(id)}`}
            >
              <span>Dépôts-ventes</span>
              <ArrowRight size={16} aria-hidden />
            </Link>
          </div>
          <h2>Rachats associés</h2>
          <p className="muted contact-history-caption">Derniers dossiers créés</p>
          <LoadState
            loading={purchases.busy}
            error={purchases.error}
            retry={purchases.reload}
            empty={
              !purchases.busy && !purchases.items.length
                ? 'Aucun rachat associé à ce contact.'
                : undefined
            }
          />
          <div className="record-list">
            {purchases.items.map((row) => (
              <Link
                className="record-row"
                to={`/admin/purchases/${encodeURIComponent(row._id)}`}
                state={{ contactOrigin: id, contactSearch }}
                key={row._id}
              >
                <span>
                  <strong>{row.reference || 'Rachat'}</strong>
                  <small>
                    {formatDate(row.occurredAt)} ·{' '}
                    {(
                      {
                        pending: 'À terminer',
                        completed: 'Validé',
                        active: 'Validé',
                        cancelled: 'Annulé',
                      } as Record<string, string>
                    )[row.status] ?? row.status}
                  </small>
                </span>
                <span className="purchase-record-amount">
                  <strong>
                    {row.hasMoreItems
                      ? 'Voir le détail'
                      : row.items?.every((item) => item.purchasePriceCents != null)
                        ? formatMoney(
                            row.items.reduce((total, item) => total + item.purchasePriceCents!, 0),
                          )
                        : 'Coût à compléter'}
                  </strong>
                  <small>
                    {row.items?.length ?? 0}
                    {row.hasMoreItems ? '+' : ''} article{(row.items?.length ?? 0) > 1 ? 's' : ''}
                  </small>
                </span>
              </Link>
            ))}
          </div>
          <Pagination
            page={purchases.number}
            previous={purchases.previous}
            next={purchases.next}
            hasPrevious={purchases.hasPrevious}
            hasNext={purchases.hasNext}
            busy={purchases.busy}
          />
          <Dialog open={editing} onOpenChange={setEditing}>
            <DialogContent className="contact-form-dialog">
              <DialogTitle>Modifier le contact</DialogTitle>
              <DialogDescription>
                Les opérations existantes restent associées à cette fiche.
              </DialogDescription>
              <ContactForm
                contact={contact.data}
                onSaved={() => {
                  setEditing(false);
                  contact.reload();
                }}
              />
            </DialogContent>
          </Dialog>
        </>
      )}
    </section>
  );
}
