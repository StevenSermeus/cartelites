import { Link } from 'react-router';
import { Button } from '../components/ui/button';
import { PageHeading } from '../components/workspace/PageHeading';
import DashboardInsights from '../features/dashboard/DashboardInsights';

export function BilanPage() {
  return (
    <>
      <PageHeading title="Bilan" description="La santé de la boutique en un coup d’œil.">
        <Button asChild variant="outline">
          <Link to="/admin/capital">Capital investi</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to="/admin/settings/finance">Réglages</Link>
        </Button>
      </PageHeading>
      <DashboardInsights />
    </>
  );
}
