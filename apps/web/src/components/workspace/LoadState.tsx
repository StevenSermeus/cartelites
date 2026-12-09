import { Button } from '../ui/button';
export function LoadState({
  loading,
  error,
  empty,
  retry,
}: {
  loading?: boolean;
  error?: string;
  empty?: string;
  retry?: () => void;
}) {
  if (error)
    return (
      <div className="load-state" role="alert">
        <p>{error}</p>
        {retry && (
          <Button variant="outline" onClick={retry}>
            Réessayer
          </Button>
        )}
      </div>
    );
  if (loading)
    return (
      <p className="load-state" role="status">
        Chargement…
      </p>
    );
  if (empty) return <p className="load-state">{empty}</p>;
  return null;
}
