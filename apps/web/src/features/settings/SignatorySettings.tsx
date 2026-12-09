import { useState, type FormEvent } from 'react';
import { useResource } from '../../hooks/useResource';
import { useAuth } from '../../providers/AuthProvider';
import { SignaturePad } from '../../components/forms/SignaturePad';
import type { SignatoryProfile } from '../../receiptPdf';
import { Input } from '../../components/ui/input';
import { Button } from '../../components/ui/button';
import { LoadState } from '../../components/workspace/LoadState';
export function SignatorySettings() {
  const profile = useResource<SignatoryProfile>('/auth/profile');
  return (
    <>
      <LoadState loading={profile.loading} error={profile.error} retry={profile.reload} />
      {profile.data && <ProfileForm initial={profile.data} />}
    </>
  );
}
function ProfileForm({ initial }: { initial: SignatoryProfile }) {
  const { request } = useAuth(),
    [draft, setDraft] = useState(initial),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !draft.firstName.trim() || !draft.lastName.trim() || !draft.capacity.trim()) return;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await request('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: draft.firstName.trim(),
          lastName: draft.lastName.trim(),
          capacity: draft.capacity.trim(),
          signature: draft.signature ?? null,
        }),
      });
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="detail-panel form-stack signatory-settings" onSubmit={submit}>
      {(['firstName', 'lastName', 'capacity'] as const).map((field, index) => (
        <label className="form-stack" key={field}>
          {['Prénom', 'Nom', 'Qualité du signataire'][index]} · obligatoire
          <Input
            required
            disabled={busy}
            maxLength={100}
            placeholder={field === 'capacity' ? 'Ex. gérant, responsable de boutique' : undefined}
            value={draft[field]}
            onChange={(event) => {
              setSaved(false);
              setDraft((value) => ({ ...value, [field]: event.target.value }));
            }}
          />
        </label>
      ))}
      <details className="signatory-optional" open={Boolean(initial.signature?.length)}>
        <summary>Signature réutilisable · facultative</summary>
        <p>Ajoutez-la maintenant ou lors de la signature d’un document.</p>
        <SignaturePad
          label="Tracez votre signature"
          minHeight={160}
          value={draft.signature ?? []}
          disabled={busy}
          onChange={(signature) => {
            setSaved(false);
            setDraft((value) => ({ ...value, signature }));
          }}
        />
      </details>
      <LoadState error={error} />
      <Button
        disabled={
          busy || !draft.firstName.trim() || !draft.lastName.trim() || !draft.capacity.trim()
        }
      >
        {busy ? 'Enregistrement…' : 'Enregistrer mon profil'}
      </Button>
      {saved && <p role="status">Profil enregistré.</p>}
    </form>
  );
}
