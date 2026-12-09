import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { usePurchaseDraft } from './PurchaseDraftProvider';
import { useAuth } from '../../providers/AuthProvider';
import { ClientPicker } from '../contacts/ClientPicker';
import { ContactForm } from '../contacts/ContactForm';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../../components/ui/dialog';
export function PurchaseContactStep() {
  const { draft, update } = usePurchaseDraft(),
    { request } = useAuth(),
    navigate = useNavigate(),
    [params] = useSearchParams(),
    [creating, setCreating] = useState(false);
  const requested = params.get('sellerId');
  useEffect(() => {
    if (requested && !draft.sellerId) update({ sellerId: requested });
  }, [requested, draft.sellerId]);
  return (
    <div className="detail-panel form-stack">
      <ClientPicker
        clients={[]}
        value={draft.sellerId}
        onChange={(sellerId) => update({ sellerId })}
        onCreate={() => setCreating(true)}
        request={request}
        label="Rechercher le vendeur"
      />
      <div className="form-grid">
        <label className="form-stack">
          Date du rachat
          <Input
            type="date"
            value={draft.date}
            onChange={(event) => update({ date: event.target.value })}
          />
        </label>
        <label className="form-stack">
          Référence (facultative)
          <Input
            value={draft.reference}
            onChange={(event) => update({ reference: event.target.value })}
          />
        </label>
      </div>
      <Button
        disabled={!draft.sellerId || !draft.date}
        onClick={() => navigate('/admin/purchases/new/cards')}
      >
        Continuer vers les cartes
      </Button>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogTitle>Nouveau contact</DialogTitle>
          <DialogDescription>La nouvelle fiche sera sélectionnée pour ce rachat.</DialogDescription>
          <ContactForm
            onSaved={(sellerId) => {
              update({ sellerId });
              setCreating(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
