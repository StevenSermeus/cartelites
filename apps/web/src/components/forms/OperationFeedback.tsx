import { LoadState } from '../workspace/LoadState';
import { Button } from '../ui/button';
export function OperationFeedback({
  state,
  error,
  release,
}: {
  state: string;
  error: string;
  release: () => void;
}) {
  return (
    <>
      <LoadState error={error} />
      {state === 'unknown' && (
        <p role="status">
          La confirmation n’a pas encore été reçue. Réessayez la même opération : aucun nouvel
          identifiant ne sera créé.
        </p>
      )}
      {state === 'rejected' && (
        <Button type="button" variant="outline" onClick={release}>
          Corriger les informations
        </Button>
      )}
    </>
  );
}
