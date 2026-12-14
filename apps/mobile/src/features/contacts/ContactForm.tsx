import { useRef, useState } from 'react';
import { Button } from 'heroui-native/button';
import * as Crypto from 'expo-crypto';
import { request, updateSeller, type Seller } from '../../data/apiRepository';
import { captureAccountScope } from '../../auth/session';
import { FormField } from '../../components/forms/FormField';
import { LoadState } from '../../components/workspace/LoadState';
type Draft = { name: string; email: string; phone: string; address: string; vatNumber: string };
export function ContactForm({
  contact,
  onSaved,
}: {
  contact?: Seller;
  onSaved: (id: string) => void;
}) {
  const [draft, setDraft] = useState<Draft>({
    name: contact?.name ?? '',
    email: contact?.email ?? '',
    phone: contact?.phone ?? '',
    address: contact?.address ?? '',
    vatNumber: contact?.vatNumber ?? '',
  });
  const intent = useRef<object | null>(null),
    lock = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function save() {
    if (lock.current) return;
    if (!draft.name.trim()) {
      setError('Le nom est obligatoire.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const scope = await captureAccountScope();
      const payload = {
        name: draft.name.trim(),
        email: draft.email.trim() || undefined,
        phone: draft.phone.trim() || undefined,
        address: draft.address.trim() || undefined,
      vatNumber: draft.vatNumber.trim().toUpperCase() || undefined,
      };
      if (!contact) intent.current ??= { operationId: Crypto.randomUUID(), ...payload };
      const result = contact
        ? await updateSeller(contact._id, payload)
        : await request<{ id: string }>('/sellers', intent.current!);
      scope.assertActive();
      intent.current = null;
      onSaved(result.id);
    } catch (reason) {
      const status = (reason as { status?: number }).status;
      if (status && [400, 401, 403, 404, 422].includes(status)) intent.current = null;
      setError(reason instanceof Error ? reason.message : 'Enregistrement non confirmé.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      {(['name', 'email', 'phone', 'address', 'vatNumber'] as const).map((field, index) => (
        <FormField
          key={field}
          label={
            [
              'Nom (obligatoire)',
              'Adresse e-mail (facultatif)',
              'Téléphone (facultatif)',
              'Adresse (facultatif)',
              'Numéro de TVA (entreprise, facultatif)',
            ][index]
          }
          multiline={field === 'address'}
          numberOfLines={field === 'address' ? 3 : 1}
          textAlignVertical={field === 'address' ? 'top' : 'center'}
          style={field === 'address' ? { minHeight: 96, paddingTop: 12 } : undefined}
          value={draft[field]}
          onChangeText={(value) => setDraft((previous) => ({ ...previous, [field]: value }))}
          editable={!busy && !intent.current}
          keyboardType={
            field === 'email' ? 'email-address' : field === 'phone' ? 'phone-pad' : 'default'
          }
          autoCapitalize={field === 'email' ? 'none' : 'sentences'}
        />
      ))}
      <LoadState error={error} />
      <Button isDisabled={busy} onPress={() => void save()}>
        <Button.Label>
          {busy
            ? 'Enregistrement…'
            : intent.current
              ? 'Reprendre le même enregistrement'
              : 'Enregistrer'}
        </Button.Label>
      </Button>
    </>
  );
}
