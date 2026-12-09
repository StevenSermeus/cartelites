import { usePurchaseDraft } from '../features/purchases/PurchaseDraftProvider';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { RootStack } from '../navigation/types';
import type { Seller } from '../data/apiRepository';
import { useResource } from '../hooks/useResource';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { LoadState } from '../components/workspace/LoadState';
import { ContactForm } from '../features/contacts/ContactForm';
export function ContactEditorPage({
  route,
  navigation,
}: NativeStackScreenProps<RootStack, 'ContactEditor'>) {
  const drafts = usePurchaseDraft();
  const id = route.params.id,
    data = useResource<Seller>(id ? `/sellers/${encodeURIComponent(id)}` : null);
  return (
    <ScreenLayout>
      <PageHeading
        title={id ? 'Modifier le contact' : 'Nouveau contact'}
        description="Une seule fiche pour vos opérations."
      />
      <LoadState loading={!!id && data.loading} error={data.error} retry={data.reload} />
      {(!id || data.data) && (
        <ContactForm
          contact={data.data}
          onSaved={(saved) => {
            if (route.params.purchaseDraftId === drafts.active.id) {
              drafts.setClientId(saved);
              navigation.goBack();
            } else if (id) navigation.goBack();
            else navigation.replace('ContactDetail', { id: saved });
          }}
        />
      )}
    </ScreenLayout>
  );
}
