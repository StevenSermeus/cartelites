import { useRef, useState, type FormEvent } from 'react';
import type { Client } from '../../models';
import { useAuth } from '../../providers/AuthProvider';
import { useOperation } from '../../hooks/useOperation';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Button } from '../../components/ui/button';
import { OperationFeedback } from '../../components/forms/OperationFeedback';
import { LoadState } from '../../components/workspace/LoadState';
export function ContactForm({
  contact,
  onSaved,
}: {
  contact?: Client;
  onSaved: (id: string) => void;
}) {
  const { request } = useAuth(),
    operation = useOperation<{ id: string }>('contact:new');
  const initial =
    !contact && operation.current
      ? (JSON.parse(operation.current.body) as Partial<Client>)
      : contact;
  const [draft, setDraft] = useState({
    name: initial?.name ?? '',
    email: initial?.email ?? '',
    phone: initial?.phone ?? '',
    address: initial?.address ?? '',
    vatNumber: initial?.vatNumber ?? '',
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (lock.current) return;
    const payload = {
      name: draft.name.trim(),
      email: draft.email.trim() || undefined,
      phone: draft.phone.trim() || undefined,
      address: draft.address.trim() || undefined,
      vatNumber: draft.vatNumber.trim().toUpperCase() || undefined,
    };
    if (!payload.name) {
      setError('Le nom est obligatoire.');
      return;
    }
    if (!contact) {
      const result = await operation.submit('/sellers', payload);
      if (result) {
        operation.release();
        onSaved(result.id);
      }
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await request(`/sellers/${encodeURIComponent(contact._id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onSaved(contact._id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement impossible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <form className="form-stack contact-form" onSubmit={submit}>
      <fieldset disabled={busy || (!contact && operation.frozen)} className="form-stack">
        {(['name', 'email', 'phone', 'address', 'vatNumber'] as const).map((field, index) => (
          <div className="form-stack" key={field}>
            <Label htmlFor={`contact-${field}`}>
              {['Nom / raison sociale', 'E-mail', 'Téléphone', 'Adresse', 'Numéro de TVA (entreprise)'][index]}
              <span className="muted-note">
                {field === 'name' ? ' · obligatoire' : ' · facultatif'}
              </span>
            </Label>
            <Input
              id={`contact-${field}`}
              required={field === 'name'}
              type={field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'}
              autoComplete={['name', 'email', 'tel', 'street-address'][index]}
              value={draft[field]}
              onChange={(event) => setDraft((value) => ({ ...value, [field]: event.target.value }))}
            />
          </div>
        ))}
      </fieldset>
      <LoadState error={error} />
      {!contact && (
        <OperationFeedback
          state={operation.state}
          error={operation.error}
          release={operation.release}
        />
      )}
      <Button disabled={busy || operation.busy}>
        {busy || operation.busy
          ? 'Enregistrement…'
          : operation.state === 'unknown' && !contact
            ? 'Reprendre l’enregistrement'
            : contact
              ? 'Enregistrer les modifications'
              : 'Créer le contact'}
      </Button>
    </form>
  );
}
