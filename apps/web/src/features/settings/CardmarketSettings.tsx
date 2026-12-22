import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { useAuth } from '../../providers/AuthProvider';

type Account = { accountId: string; keyId: string; version: number };
type Snapshot = {
  config: {
    requestIntervalMs: number;
    schedulingMode: 'balanced' | 'convention';
    updatedAt: number;
  };
  credentials: { revision: number; accounts: Account[] };
  diagnostic: Record<string, any>;
};
const message = (error: unknown) => {
  const code = error instanceof Error ? error.message : '';
  return (
    (
      {
        CARDMARKET_CREDENTIALS_CONFLICT:
          'Les comptes ont changé ailleurs. Actualisez les comptes puis ressaisissez votre modification.',
        CARDMARKET_CREDENTIALS_KEY_MISSING:
          'La clé de chiffrement doit être configurée sur le serveur avant d’ajouter un compte.',
        CARDMARKET_DUPLICATE_ACCOUNT: 'Ce compte est déjà enregistré.',
        CARDMARKET_ACCOUNT_USERNAME_AND_PASSWORD_REQUIRED:
          'Indiquez le nom d’utilisateur et le mot de passe pour chaque compte à ajouter ou remplacer.',
        CARDMARKET_SETTINGS_UNAVAILABLE:
          'Le service de configuration est indisponible. Vérifiez son activation puis réessayez.',
      } as Record<string, string>
    )[code] ??
    (code || 'Opération impossible.')
  );
};
const diagnosticLabel = (value: any) =>
  (
    ({
      completed: 'Limite non atteinte au rythme testé',
      rate_limited: 'Limité par le site',
      challenge: 'Vérification anti-robot',
      login_needed: 'Connexion requise',
      session_mismatch: 'Session non reconnue',
      unavailable: 'Indisponible',
      timeout: 'Délai dépassé',
      lease_lost: 'Worker interrompu',
    }) as Record<string, string>
  )[String(value)] ??
  (value === 'queued' ? 'En attente' : value === 'running' ? 'En cours' : 'Aucun résultat');
const dateLabel = (value: unknown) =>
  typeof value === 'number' && value > 0 ? new Date(value).toLocaleString() : '—';

export function CardmarketSettings() {
  const { request } = useAuth();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [interval, setIntervalValue] = useState('30');
  const [mode, setMode] = useState<'balanced' | 'convention'>('balanced');
  const [keep, setKeep] = useState<boolean[]>([]);
  const [replacement, setReplacement] = useState<{ username: string; password: string }[]>([]);
  const [diagnostic, setDiagnostic] = useState<'anonymous' | 'authenticated'>('anonymous');
  const [newAccount, setNewAccount] = useState({ username: '', password: '' });
  const load = useCallback(async () => {
    const data = await request<Snapshot>('/cardmarket-settings');
    setSnapshot(data);
    setIntervalValue(String(data.config.requestIntervalMs / 1000));
    setMode(data.config.schedulingMode);
    setKeep(data.credentials.accounts.map(() => true));
    setReplacement(data.credentials.accounts.map(() => ({ username: '', password: '' })));
  }, [request]);
  const refresh = useCallback(async () => {
    const data = await request<Snapshot>('/cardmarket-settings');
    setSnapshot((current) =>
      current ? { ...current, config: data.config, diagnostic: data.diagnostic } : data,
    );
    setIntervalValue(String(data.config.requestIntervalMs / 1000));
    setMode(data.config.schedulingMode);
  }, [request]);
  const reloadAccounts = useCallback(async () => {
    const data = await request<Snapshot>('/cardmarket-settings');
    setSnapshot((current) =>
      current ? { ...current, credentials: data.credentials, diagnostic: data.diagnostic } : data,
    );
    setKeep(data.credentials.accounts.map(() => true));
    setReplacement(data.credentials.accounts.map(() => ({ username: '', password: '' })));
    setNewAccount({ username: '', password: '' });
  }, [request]);
  useEffect(() => {
    void load().catch((e) => setError(message(e)));
  }, [load]);
  useEffect(() => {
    if (!snapshot?.diagnostic || !['queued', 'running'].includes(snapshot.diagnostic.state)) return;
    const timer = window.setInterval(() => {
      void request<Snapshot>('/cardmarket-settings')
        .then((latest) =>
          setSnapshot((current) =>
            current ? { ...current, diagnostic: latest.diagnostic } : current,
          ),
        )
        .catch(() => undefined);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [snapshot?.diagnostic?.generation, snapshot?.diagnostic?.state, request]);
  async function saveConfig() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await request('/cardmarket-settings/config', {
        method: 'PATCH',
        body: JSON.stringify({
          requestIntervalMs: Math.round(Number(interval) * 1000),
          schedulingMode: mode,
        }),
      });
      await refresh();
      setNotice('Réglages Cardmarket enregistrés.');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function saveAccounts(event: React.FormEvent) {
    event.preventDefault();
    if (!snapshot || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const accounts = snapshot.credentials.accounts.flatMap<{
        accountId?: string;
        username?: string;
        password?: string;
      }>((account, index) => {
        if (!keep[index]) return [];
        const replacementValue = replacement[index] ?? { username: '', password: '' };
        return replacementValue.username || replacementValue.password
          ? [{ username: replacementValue.username, password: replacementValue.password }]
          : [{ accountId: account.accountId }];
      });
      const newUsername = newAccount.username.trim();
      const newPassword = newAccount.password;
      if (newUsername || newPassword)
        accounts.push({ username: newUsername, password: newPassword });
      await request('/cardmarket-settings/accounts', {
        method: 'PUT',
        body: JSON.stringify({ expectedRevision: snapshot.credentials.revision, accounts }),
      });
      setNewAccount({ username: '', password: '' });
      setReplacement((current) => current.map(() => ({ username: '', password: '' })));
      await reloadAccounts();
      setNotice('Comptes enregistrés. Les workers prennent la nouvelle révision automatiquement.');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function startDiagnostic() {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await request<Record<string, any>>('/cardmarket-settings/diagnostic', {
        method: 'POST',
        body: JSON.stringify({ mode: diagnostic, sampleCount: 5 }),
      });
      setSnapshot((current) =>
        current ? { ...current, diagnostic: { ...current.diagnostic, ...result } } : current,
      );
      setNotice('Diagnostic lancé. Les résultats s’afficheront ici.');
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  if (!snapshot)
    return (
      <section className="detail-panel form-stack" role={error ? 'alert' : 'status'}>
        <p>{error || 'Chargement des réglages Cardmarket…'}</p>
        <Button variant="outline" onClick={() => void load().catch((e) => setError(message(e)))}>
          Réessayer
        </Button>
      </section>
    );
  return (
    <section className="detail-panel form-stack" style={{ maxWidth: 760 }}>
      <h2>Service Cardmarket</h2>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <p>
        Les réglages sont partagés par les deux workers. Les mots de passe sont chiffrés côté API et
        ne sont jamais renvoyés au navigateur.
      </p>
      <div className="form-stack">
        <h3>Rythme de collecte</h3>
        <label>
          Intervalle minimal entre requêtes (secondes)
          <Input
            type="number"
            min="1"
            max="300"
            step="0.001"
            value={interval}
            onChange={(e) => setIntervalValue(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          Mode de planification
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'balanced' | 'convention')}
            disabled={busy}
          >
            <option value="balanced">Équilibré</option>
            <option value="convention">Priorité à la convention</option>
          </select>
        </label>
        <Button
          onClick={() => void saveConfig()}
          disabled={
            busy ||
            !Number.isFinite(Number(interval)) ||
            Number(interval) < 1 ||
            Number(interval) > 300
          }
        >
          Enregistrer le rythme
        </Button>
      </div>
      <form className="form-stack" onSubmit={saveAccounts}>
        <h3>Comptes de collecte ({snapshot.credentials.accounts.length}/2)</h3>
        {snapshot.credentials.accounts.map((account, index) => (
          <fieldset
            key={account.accountId}
            className="form-stack"
            style={{ border: '1px solid var(--border)', padding: 12 }}
          >
            <label>
              <input
                type="checkbox"
                checked={keep[index] ?? true}
                onChange={(e) =>
                  setKeep((current) =>
                    current.map((value, i) => (i === index ? e.target.checked : value)),
                  )
                }
                disabled={busy}
              />{' '}
              Conserver le compte {index + 1}
            </label>
            <label>
              Remplacer avec un nouveau nom d’utilisateur
              <Input
                autoComplete="off"
                maxLength={200}
                value={replacement[index]?.username ?? ''}
                onChange={(e) =>
                  setReplacement((current) =>
                    current.map((value, i) =>
                      i === index ? { ...value, username: e.target.value } : value,
                    ),
                  )
                }
                disabled={busy || !keep[index]}
              />
            </label>
            <label>
              Nouveau mot de passe
              <Input
                type="password"
                autoComplete="new-password"
                maxLength={4096}
                value={replacement[index]?.password ?? ''}
                onChange={(e) =>
                  setReplacement((current) =>
                    current.map((value, i) =>
                      i === index ? { ...value, password: e.target.value } : value,
                    ),
                  )
                }
                disabled={busy || !keep[index]}
              />
            </label>
          </fieldset>
        ))}
        {snapshot.credentials.accounts.length < 2 && (
          <fieldset
            className="form-stack"
            style={{ border: '1px solid var(--border)', padding: 12 }}
          >
            <legend>Ajouter un compte</legend>
            <label>
              Nom d’utilisateur
              <Input
                autoComplete="off"
                maxLength={200}
                value={newAccount.username}
                onChange={(e) => setNewAccount((value) => ({ ...value, username: e.target.value }))}
                disabled={busy}
              />
            </label>
            <label>
              Mot de passe
              <Input
                type="password"
                autoComplete="new-password"
                maxLength={4096}
                value={newAccount.password}
                onChange={(e) => setNewAccount((value) => ({ ...value, password: e.target.value }))}
                disabled={busy}
              />
            </label>
          </fieldset>
        )}
        <p>
          Laissez les champs vides pour conserver un compte. Décochez un compte pour le supprimer ;
          sans compte, la collecte devient anonyme.
        </p>
        <Button type="submit" disabled={busy}>
          Enregistrer les comptes
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void reloadAccounts()
              .then(() => setError(''))
              .catch((e) => setError(message(e)))
          }
        >
          Actualiser les comptes et annuler la saisie
        </Button>
      </form>
      <div className="form-stack">
        <h3>Diagnostic</h3>
        <p>
          Un échantillon de cinq chargements de fiche vérifie le parcours et mesure le rythme réel
          du worker. Les ressources annexes du navigateur ne sont pas comptées. Un résultat réussi
          ne prouve pas le quota maximal de Cardmarket. Le test s’arrête au premier refus ou
          problème de connexion.
        </p>
        <label>
          Session à vérifier
          <select
            value={diagnostic}
            onChange={(e) => setDiagnostic(e.target.value as 'anonymous' | 'authenticated')}
            disabled={busy}
          >
            <option value="anonymous">Anonyme</option>
            <option value="authenticated">Authentifiée</option>
          </select>
        </label>
        <Button
          variant="outline"
          onClick={() => void startDiagnostic()}
          disabled={
            busy ||
            snapshot.diagnostic.state === 'queued' ||
            snapshot.diagnostic.state === 'running' ||
            (diagnostic === 'authenticated' && snapshot.credentials.accounts.length === 0)
          }
        >
          Lancer 5 chargements de fiche
        </Button>
        <p role="status">
          État : {diagnosticLabel(snapshot.diagnostic.outcome ?? snapshot.diagnostic.state)}
        </p>
        {snapshot.diagnostic.mode && (
          <p>Session : {snapshot.diagnostic.mode === 'anonymous' ? 'anonyme' : 'authentifiée'}</p>
        )}
        {(snapshot.diagnostic.requests !== undefined ||
          snapshot.diagnostic.successful !== undefined) && (
          <p>
            Chargements réussis : {snapshot.diagnostic.successful ?? 0} /{' '}
            {snapshot.diagnostic.requests ?? 0}
          </p>
        )}
        {snapshot.diagnostic.lastHttpStatus && (
          <p>Dernier statut HTTP : {snapshot.diagnostic.lastHttpStatus}</p>
        )}
        {snapshot.diagnostic.observedIntervalMs !== undefined && (
          <p>Intervalle observé : {(snapshot.diagnostic.observedIntervalMs / 1000).toFixed(1)} s</p>
        )}
        {snapshot.diagnostic.elapsedMs !== undefined && (
          <p>Durée : {(snapshot.diagnostic.elapsedMs / 1000).toFixed(1)} s</p>
        )}
        {snapshot.diagnostic.retryAt && (
          <p>Prochaine tentative après : {dateLabel(snapshot.diagnostic.retryAt)}</p>
        )}
        {(snapshot.diagnostic.lastAnonymous || snapshot.diagnostic.lastAuthenticated) && (
          <div>
            <h4>Derniers résultats</h4>
            {(['lastAnonymous', 'lastAuthenticated'] as const).map((key) => {
              const item = snapshot.diagnostic[key];
              return item ? (
                <p key={key}>
                  {key === 'lastAnonymous' ? 'Anonyme' : 'Authentifiée'} :{' '}
                  {diagnosticLabel(item.outcome ?? item.state)}
                  {item.successful !== undefined
                    ? ` · ${item.successful}/${item.requests ?? item.sampleCount} chargements`
                    : ''}
                  {item.observedIntervalMs !== undefined
                    ? ` · ${(item.observedIntervalMs / 1000).toFixed(1)} s entre requêtes`
                    : ''}
                  {item.completedAt ? ` · ${dateLabel(item.completedAt)}` : ''}
                </p>
              ) : null;
            })}
          </div>
        )}
      </div>
    </section>
  );
}
