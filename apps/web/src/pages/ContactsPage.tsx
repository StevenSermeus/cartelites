import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Client } from '../models';
import { useAuth } from '../providers/AuthProvider';
import { useReadPage } from '../useReadPage';
import { PageHeading } from '../components/workspace/PageHeading';
import { PageSearch } from '../components/workspace/PageSearch';
import { LoadState } from '../components/workspace/LoadState';
import { Pagination } from '../components/workspace/Pagination';
import { Button } from '../components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../components/ui/dialog';
import { ContactForm } from '../features/contacts/ContactForm';
export function ContactsPage({ id: _id }: { id?: 'contacts' }) {
  const { request } = useAuth(),
    [params] = useSearchParams(),
    navigate = useNavigate();
  const data = useReadPage<Client>(request, '/sellers', { search: params.get('q') ?? '' }, true);
  const [creating, setCreating] = useState(false);
  return (
    <section className="contacts-page">
      <PageHeading title="Contacts" description="Retrouvez vos contacts et leurs opérations.">
        <Button onClick={() => setCreating(true)}>Nouveau contact</Button>
      </PageHeading>
      <div className="sticky-search">
        <PageSearch label="Nom, e-mail ou téléphone" />
      </div>
      <LoadState
        loading={data.busy}
        error={data.error}
        retry={data.reload}
        empty={
          !data.busy && !data.items.length
            ? 'Aucun contact dans cette page. Ajustez la recherche ou créez une fiche.'
            : undefined
        }
      />
      <div className="record-list">
        {data.items.map((contact) => (
          <Link
            className="record-row"
            key={contact._id}
            to={`/admin/clients/${encodeURIComponent(contact._id)}`}
            state={{ contactSearch: params.toString() }}
          >
            <span className="contact-avatar" aria-hidden>
              {contact.name.slice(0, 1)}
            </span>
            <span>
              <strong>{contact.name}</strong>
              <small>
                {[contact.email, contact.phone].filter(Boolean).join(' · ') ||
                  'Coordonnées à compléter'}
              </small>
            </span>
            <span aria-hidden>→</span>
          </Link>
        ))}
      </div>
      <Pagination
        page={data.number}
        previous={data.previous}
        next={data.next}
        hasPrevious={data.hasPrevious}
        hasNext={data.hasNext}
        busy={data.busy}
      />
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="contact-form-dialog">
          <DialogTitle>Nouveau contact</DialogTitle>
          <DialogDescription>
            Créez une fiche pour vos prochains rachats, ventes ou dépôts.
          </DialogDescription>
          <ContactForm
            onSaved={(id) => {
              setCreating(false);
              navigate(`/admin/clients/${encodeURIComponent(id)}`, {
                state: { contactSearch: params.toString() },
              });
            }}
          />
        </DialogContent>
      </Dialog>
    </section>
  );
}
