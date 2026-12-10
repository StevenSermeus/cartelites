import { MarketCredentials } from './MarketCredentials';
import { useResource } from '../../hooks/useResource';
import { useState } from 'react';
import { useAuth } from '../../providers/AuthProvider';
import { Link } from 'react-router';
import { Button } from '../../components/ui/button';
import { LoadState } from '../../components/workspace/LoadState';
export function AccountSettings() {
  const account = useResource<{ email: string }>('/auth/account');
  const auth = useAuth(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function logout() {
    setBusy(true);
    setError('');
    try {
      await auth.logout();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Déconnexion impossible.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <section className="detail-panel" style={{ maxWidth: 720 }}>
        <h2>Votre connexion</h2>
        <p>Session connectée à votre espace professionnel.</p>
        <LoadState loading={account.loading} error={account.error} retry={account.reload} />
        <dl className="facts" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
          <div>
            <dt>Adresse e-mail</dt>
            <dd style={{ overflowWrap: 'anywhere' }}>
              {account.data?.email ?? (account.loading ? 'Chargement…' : 'Non disponible')}
            </dd>
          </div>
        </dl>
        <h2>Sécurité du compte</h2>
        <p className="muted-note">
          Recevez un lien par e-mail pour choisir un nouveau mot de passe.
        </p>
        <div className="filter-bar">
          <Button asChild variant="outline">
            <Link to="/mot-de-passe-oublie" state={{ returnTo: 'account' }}>
              Réinitialiser le mot de passe
            </Link>
          </Button>
          <LoadState error={error} />
          <Button variant="ghost" disabled={busy} onClick={() => void logout()}>
            {busy ? 'Déconnexion…' : 'Se déconnecter'}
          </Button>
        </div>
      </section>
      <MarketCredentials />
    </>
  );
}
