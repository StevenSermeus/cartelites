import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { PageHeading } from '@/components/workspace/PageHeading';
export function NotFoundPage() {
  return (
    <>
      <PageHeading
        title="Page introuvable"
        description="Cette adresse ne correspond à aucune rubrique."
      />
      <Button asChild>
        <Link to="/admin/dashboard">Revenir à l’accueil</Link>
      </Button>
    </>
  );
}
