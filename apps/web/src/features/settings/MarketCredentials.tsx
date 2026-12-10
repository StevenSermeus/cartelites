import { useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../../providers/AuthProvider';
import { useResource } from '../../hooks/useResource';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { LoadState } from '../../components/workspace/LoadState';

type Credential = {
  credentialId: string;
  label: string;
  createdAt: number;
  expiresAt: number | null;
  revokedAt?: number;
  invalidated?: boolean;
};
type Page = { items: Credential[]; nextCursor: string | null };
export function MarketCredentials() {
  const { request } = useAuth();
  const [cursor, setCursor] = useState<string | null>(null);
  const page = useResource<Page>(
    `/market-capture/credentials${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
  );
  const [label, setLabel] = useState('');
  const [duration, setDuration] = useState('30');
  const [issued, setIssued] = useState<{ token: string; credentialId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function create(event: FormEvent) {
    event.preventDefault();
    if (locked.current || !label.trim()) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<{ token: string; credentialId: string }>(
        '/market-capture/credentials',
        {
          method: 'POST',
          body: JSON.stringify({
            label: label.trim(),
            days: duration === 'lifetime' ? null : Number(duration),
          }),
        },
      );
      setIssued(result);
      setLabel('');
      setCursor(null);
      page.reload();
    } catch {
      setError('Création impossible. Actualisez la liste avant de réessayer.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function remove(credential: Credential) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request(`/market-capture/credentials/${encodeURIComponent(credential.credentialId)}`, {
        method: 'DELETE',
      });
      if (issued?.credentialId === credential.credentialId) setIssued(null);
      setNotice('Jeton supprimé. Cet accès ne peut plus envoyer de données.');
      page.reload();
    } catch {
      setError('Suppression non confirmée. Actualisez la liste puis réessayez.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="detail-panel form-stack" style={{ maxWidth: 720 }}>
      <h2>Extension Cardmarket</h2>
      <p>
        Créez un jeton à coller dans votre extension. Il autorise uniquement l’envoi des offres.
      </p>
      {issued ? (
        <div className="form-stack">
          <label className="form-stack">
            Votre nouveau jeton — affiché une seule fois
            <Input
              readOnly
              value={issued.token}
              autoComplete="off"
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <Button variant="outline" onClick={() => setIssued(null)}>
            J’ai copié le jeton
          </Button>
        </div>
      ) : (
        <form className="form-stack" onSubmit={create}>
          <label className="form-stack">
            Nom de l’accès
            <Input
              required
              maxLength={80}
              value={label}
              disabled={busy}
              placeholder="Chrome personnel"
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <label className="form-stack">
            Validité
            <select
              value={duration}
              disabled={busy}
              onChange={(event) => setDuration(event.target.value)}
            >
              <option value="1">1 jour</option>
              <option value="30">30 jours</option>
              <option value="90">90 jours</option>
              <option value="lifetime">Sans expiration</option>
            </select>
          </label>
          <Button disabled={busy || !label.trim()}>{busy ? 'En cours…' : 'Créer un jeton'}</Button>
        </form>
      )}
      <LoadState loading={page.loading} error={page.error} retry={page.reload} />
      <LoadState error={error} />
      {notice && <p role="status">{notice}</p>}
      {page.data?.items.length === 0 && <p>Aucun jeton sur cette page.</p>}
      {page.data?.items.map((credential) => (
        <div
          key={credential.credentialId}
          className="form-stack"
          style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}
        >
          <strong>{credential.label}</strong>
          <span>
            {credential.revokedAt !== undefined || credential.invalidated
              ? 'Révoqué'
              : credential.expiresAt !== null && credential.expiresAt <= Date.now()
                ? 'Expiré'
                : credential.expiresAt === null
                  ? 'Sans expiration'
                  : `Expire le ${new Date(credential.expiresAt).toLocaleDateString('fr-FR')}`}
          </span>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => void remove(credential)}
            aria-label={`Supprimer le jeton ${credential.label}`}
          >
            Supprimer
          </Button>
        </div>
      ))}
      <div className="filter-bar">
        {cursor && (
          <Button variant="ghost" disabled={busy || page.loading} onClick={() => setCursor(null)}>
            Première page
          </Button>
        )}
        {page.data?.nextCursor && (
          <Button
            variant="outline"
            disabled={busy || page.loading}
            onClick={() => setCursor(page.data!.nextCursor)}
          >
            Suivants
          </Button>
        )}
      </div>
      <p className="muted-note">
        Supprimer un jeton coupe immédiatement son accès. Les prix déjà collectés sont conservés.
        Même sans expiration, un jeton cesse de fonctionner après une réinitialisation du mot de
        passe ou la désactivation du compte.
      </p>
    </section>
  );
}
