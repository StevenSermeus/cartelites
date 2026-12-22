import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/button';
import { SignatorySettings } from '../features/settings/SignatorySettings';
import { SectionLayout } from '../layouts/SectionLayout';
import { DestinationLink } from '../components/workspace/DestinationLink';
import { PageHeading } from '../components/workspace/PageHeading';
import { pages } from '@tcg-marge/navigation';
import { AccountSettings } from '../features/settings/AccountSettings';
import { AppearanceSettings } from '../features/settings/AppearanceSettings';
import { GradingCompanies } from '../features/settings/GradingCompanies';
import { FinanceSettings } from '../features/settings/FinanceSettings';
import { useAuth } from '../providers/AuthProvider';
import { CardmarketSettings } from '../features/settings/CardmarketSettings';
export function SettingsPage({
  id = 'settings',
}: {
  id?: 'settings' | 'account' | 'signature' | 'appearance' | 'grading' | 'finance' | 'cardmarket';
}) {
  const { request } = useAuth();
  if (id === 'settings')
    return (
      <>
        <SectionLayout id={id} />
        <div className="destination-grid">
          <DestinationLink id="cardmarket" />
        </div>
      </>
    );
  return (
    <>
      <Button asChild variant="ghost" className="settings-back">
        <Link to="/admin/settings">
          <ArrowLeft aria-hidden="true" size={18} />
          Réglages
        </Link>
      </Button>
      <PageHeading
        title={pages[id].title}
        description={
          id === 'account' ? 'Votre session et la sécurité de votre accès.' : pages[id].description
        }
      />
      {id === 'signature' ? (
        <SignatorySettings />
      ) : id === 'account' ? (
        <AccountSettings />
      ) : id === 'appearance' ? (
        <AppearanceSettings />
      ) : id === 'finance' ? (
        <FinanceSettings />
      ) : id === 'cardmarket' ? (
        <CardmarketSettings />
      ) : (
        <div className="feature-surface grading-settings-surface">
          <GradingCompanies request={request} />
        </div>
      )}
    </>
  );
}
