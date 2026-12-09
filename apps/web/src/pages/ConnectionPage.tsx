import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { LoadState } from '../components/workspace/LoadState';
import { useAuth } from '../providers/AuthProvider';
import { safeReturnPath } from '../lib/authNavigation';
export function ConnectionPage() {
  const auth = useAuth(),
    [params] = useSearchParams();
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [showPassword, setShowPassword] = useState(false),
    [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (auth.status?.authenticated && !auth.error)
    return <Navigate to={safeReturnPath(params.get('next'))} replace />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await auth.login(email, password, register && auth.status?.signupEnabled);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Connexion impossible.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="connection-layout public-auth">
      <Card>
        <CardHeader>
          <CardTitle>
            {register ? 'Créer votre compte professionnel' : 'Votre espace professionnel'}
          </CardTitle>
          <CardDescription>
            {register
              ? 'Un mot de passe de 12 caractères minimum protège votre compte.'
              : 'Accédez à la gestion de votre stock, de vos rachats et de vos ventes.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="public-auth-intro">
            Vous cherchez une carte ?{' '}
            <Link to="/convention">Le catalogue est accessible sans compte.</Link>
          </p>
          <form onSubmit={submit} className="form-stack">
            <Label htmlFor="login-email">Adresse e-mail</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
            <Label htmlFor="login-password">Mot de passe</Label>
            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete={register ? 'new-password' : 'current-password'}
              minLength={12}
              maxLength={256}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <Button
              type="button"
              variant="ghost"
              aria-pressed={showPassword}
              onClick={() => setShowPassword(!showPassword)}
            >
              {showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            </Button>
            <LoadState
              error={error || auth.error}
              retry={auth.error ? () => void auth.verify() : undefined}
            />
            <Button type="submit" disabled={busy || !auth.status || !!auth.error}>
              {busy ? 'Connexion…' : register ? 'Créer mon compte' : 'Se connecter'}
            </Button>
            <Link to="/mot-de-passe-oublie">Mot de passe oublié</Link>
            {auth.status?.signupEnabled && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setRegister(!register);
                  setError('');
                }}
              >
                {register ? 'J’ai déjà un compte' : 'Créer un compte'}
              </Button>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
