import { useLocation } from 'react-router';
import { useAuth } from '../providers/AuthProvider';
import { parseSignaturePath, ReceiptSigningPage } from '../features/documents/ReceiptSigning';
export function SignaturePage() {
  const { request } = useAuth(),
    location = useLocation(),
    target = parseSignaturePath(location.pathname);
  return (
    <>
      {target ? (
        <ReceiptSigningPage {...target} request={request} />
      ) : (
        <p role="alert">Ce lien de signature est invalide.</p>
      )}
    </>
  );
}
