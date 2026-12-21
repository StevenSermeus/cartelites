import { useResource } from '../hooks/useResource';
import { ScannerExecutionSettings } from '../features/scanner/ScannerExecutionSettings';
import { useState } from 'react';
import { Alert } from 'react-native';
import { Button } from 'heroui-native/button';
import { SectionLayout } from '../layouts/SectionLayout';
import { ScreenLayout } from '../layouts/ScreenLayout';
import { PageHeading } from '../components/workspace/PageHeading';
import { RecordCard } from '../components/workspace/RecordCard';
import { LoadState } from '../components/workspace/LoadState';
import { SignatorySettings } from '../features/settings/SignatorySettings';
import { GradingCompanies } from '../features/settings/GradingCompanies';
import { useAuth } from '../providers/AuthProvider';
import { useAppearance } from '../providers/AppearanceProvider';
export function SettingsPage({
  id = 'settings',
}: {
  id?: 'settings' | 'account' | 'signature' | 'appearance' | 'grading' | 'finance';
}) {
  if (id === 'finance')
    return (
      <SectionLayout id={id}>
        <RecordCard title="Disponible sur le site web" />
      </SectionLayout>
    );
  if (id === 'account') return <Account />;
  if (id === 'appearance') return <AppearanceSettings />;
  if (id === 'grading') return <GradingCompanies />;
  if (id === 'signature') return <SignatoryPage />;
  return <SectionLayout id={id}><ScannerExecutionSettings /></SectionLayout>;
}
function SignatoryPage() {
  const [editing, setEditing] = useState(false);
  return (
    <ScreenLayout>
      {!editing && (
        <PageHeading
          title="Signataire et signature"
          description="Les informations qui apparaissent sur vos documents."
        />
      )}
      <SignatorySettings onEditingChange={setEditing} />
    </ScreenLayout>
  );
}
function Account() {
  const account = useResource<{ email: string }>('/auth/account');
  const [advanced, setAdvanced] = useState(false),
    auth = useAuth(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function logout() {
    if (busy) return;
    setBusy(true);
    try {
      await auth.logout();
    } catch (reason) {
      setError(String(reason));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScreenLayout>
      <PageHeading title="Compte et connexion" description={auth.shopName ?? 'Votre boutique'} />
      <LoadState loading={account.loading} error={account.error} retry={account.reload} />
      {account.data && <RecordCard title="Adresse e-mail" description={account.data.email} />}
      <RecordCard
        title="Boutique"
        description={auth.shopName ?? 'Nom de boutique non renseigné'}
        value={auth.authenticated ? 'Connecté' : 'Déconnecté'}
      />
      <Button variant="secondary" onPress={() => setAdvanced(!advanced)}>
        <Button.Label>
          {advanced ? 'Masquer la connexion boutique' : 'Connexion boutique · avancé'}
        </Button.Label>
      </Button>
      {advanced && (
        <>
          <RecordCard title="Adresse du service" description={auth.instance ?? 'Non configurée'} />
          <RecordCard
            title="Création de compte"
            description={
              auth.signup ? 'Autorisée sur cette instance' : 'Désactivée sur cette instance'
            }
          />
        </>
      )}
      <LoadState error={error} />
      <Button
        variant="secondary"
        isDisabled={busy}
        onPress={() =>
          Alert.alert(
            'Se déconnecter ?',
            'Vérifiez les opérations en attente avant de quitter ce compte. Le choix de l’instance sera disponible sur l’écran de connexion.',
            [
              { text: 'Rester connecté', style: 'cancel' },
              { text: 'Se déconnecter', onPress: () => void logout() },
            ],
          )
        }
      >
        <Button.Label>Se déconnecter</Button.Label>
      </Button>
    </ScreenLayout>
  );
}
function AppearanceSettings() {
  const appearance = useAppearance();
  return (
    <ScreenLayout>
      <PageHeading title="Apparence" description="Choisissez votre confort de lecture." />
      {(['system', 'light', 'dark'] as const).map((value) => (
        <Button
          key={value}
          isDisabled={appearance.busy}
          accessibilityRole="radio"
          accessibilityState={{ checked: appearance.preference === value }}
          variant={appearance.preference === value ? 'primary' : 'secondary'}
          onPress={() => void appearance.select(value)}
        >
          <Button.Label>
            {appearance.preference === value ? '✓ ' : ''}
            {value === 'system' ? 'Suivre le système' : value === 'light' ? 'Clair' : 'Sombre'}
          </Button.Label>
        </Button>
      ))}
      <LoadState error={appearance.error} />
    </ScreenLayout>
  );
}
