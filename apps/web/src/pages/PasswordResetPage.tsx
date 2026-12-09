import { useState, type FormEvent } from 'react';
import { Link, useSearchParams, useLocation } from 'react-router';
import { rawRequest } from '../apiClient';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { LoadState } from '../components/workspace/LoadState';
import { PageHeading } from '../components/workspace/PageHeading';
export function PasswordResetPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams(),
    token = params.get('reset') ?? params.get('token');
  const [value, setValue] = useState(''),
    [confirmation, setConfirmation] = useState(''),
    [showPassword, setShowPassword] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (token && value !== confirmation) {
      setError('Les deux mots de passe doivent correspondre.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await rawRequest(`/auth/password-reset/${token ? 'complete' : 'request'}`, {
        method: 'POST',
        body: JSON.stringify(
          token ? { token, password: value } : { email: value.trim().toLowerCase() },
        ),
      });
      setMessage(
        token
          ? 'Votre mot de passe a été remplacé. Vous pouvez vous connecter.'
          : 'Si ce compte existe, un lien de réinitialisation lui sera envoyé.',
      );
      setValue('');
      setConfirmation('');
      if (token) setParams({}, { replace: true });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'La demande a échoué.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="connection-layout public-auth recovery-layout">
      <PageHeading
        title={
          token
            ? 'Choisir un nouveau mot de passe'
            : location.pathname === '/reinitialisation' && !message
              ? 'Un lien est nécessaire'
              : 'Retrouver votre accès'
        }
        description={
          token
            ? 'Utilisez au moins 12 caractères.'
            : location.pathname === '/reinitialisation' && !message
              ? 'Ouvrez le lien reçu par e-mail pour choisir votre nouveau mot de passe. Vous pouvez demander un nouveau lien ci-dessous.'
              : 'Retrouvez l’accès à votre espace professionnel grâce à un lien envoyé par e-mail.'
        }
      />
      {message ? (
        <p role="status">{message}</p>
      ) : (
        <form className="form-stack" onSubmit={submit}>
          <Label htmlFor="reset-value">{token ? 'Nouveau mot de passe' : 'Adresse e-mail'}</Label>
          <Input
            id="reset-value"
            type={token ? (showPassword ? 'text' : 'password') : 'email'}
            autoComplete={token ? 'new-password' : 'email'}
            required
            minLength={token ? 12 : undefined}
            maxLength={token ? 256 : undefined}
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
          {token && (
            <>
              <Label htmlFor="reset-confirm">Confirmer le mot de passe</Label>
              <Input
                id="reset-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                aria-pressed={showPassword}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
              </Button>
            </>
          )}
          <LoadState error={error} />
          <Button disabled={busy}>
            {busy ? 'Envoi…' : token ? 'Enregistrer' : 'Envoyer le lien'}
          </Button>
        </form>
      )}
      <Link
        className="back-link recovery-back"
        to={location.state?.returnTo === 'account' ? '/admin/settings/account' : '/connexion'}
      >
        {location.state?.returnTo === 'account' ? 'Revenir au compte' : 'Revenir à la connexion'}
      </Link>
    </div>
  );
}
