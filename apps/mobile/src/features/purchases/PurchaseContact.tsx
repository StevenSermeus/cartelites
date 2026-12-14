import { FormField } from '../../components/forms/FormField';
import { FormSection } from '../../components/forms/FormSection';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Button } from 'heroui-native/button';
import type { RootStack } from '../../navigation/types';
import { useOpenPage } from '../../navigation/useOpenPage';
import { PurchaseLayout } from '../../layouts/PurchaseLayout';
import { PageHeading } from '../../components/workspace/PageHeading';
import { ClientPicker } from '../shared/ClientPicker';
import { DateField } from '../shared/DateField';
import { usePurchaseDraft } from './PurchaseDraftProvider';
export function PurchaseContact() {
  const drafts = usePurchaseDraft(),
    open = useOpenPage(),
    navigation = useNavigation<NativeStackNavigationProp<RootStack>>(),
    { buyerNote, sellerNote } = drafts.active;
  return (
    <PurchaseLayout
      id="purchaseContact"
      actions={
        <Button
          isDisabled={!drafts.active.clientId || !drafts.active.date}
          onPress={() => open('purchaseCards')}
        >
          <Button.Label>Continuer vers les articles</Button.Label>
        </Button>
      }
    >
      <PageHeading
        title="Qui vous vend ?"
        description="Choisissez le vendeur et la date du rachat."
      />
      <ClientPicker
        clients={[]}
        value={drafts.active.clientId}
        label="Vendeur"
        onChange={drafts.setClientId}
        onResolved={(client) => drafts.setClientName(client.name)}
        onCreate={() => navigation.navigate('ContactEditor', { purchaseDraftId: drafts.active.id })}
      />
      <DateField label="Date du rachat" value={drafts.active.date} onChange={drafts.setDate} />
      <FormSection
        title="Notes (facultatif)"
        summary={
          [buyerNote && 'Note acheteur', sellerNote && 'Note vendeur']
            .filter(Boolean)
            .join(' · ') || 'Ajoutées au dossier de rachat'
        }
      >
        <View style={{ gap: 12 }}>
          <FormField
            label="Note de l’acheteur"
            value={buyerNote}
            onChangeText={drafts.setBuyerNote}
          />
          <FormField
            label="Note du vendeur"
            value={sellerNote}
            onChangeText={drafts.setSellerNote}
          />
        </View>
      </FormSection>
    </PurchaseLayout>
  );
}
