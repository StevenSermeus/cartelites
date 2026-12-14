import { Download, FileSpreadsheet } from 'lucide-react';
import { shopDateInput } from '../shopFormat';
import { useRef, useState } from 'react';
import { useAuth } from '../providers/AuthProvider';
import { createExportWorkbook } from '../exportWorkbook';
import { PageHeading } from '../components/workspace/PageHeading';
import { Button } from '../components/ui/button';
import { LoadState } from '../components/workspace/LoadState';
export function ExportsPage({ id: _id }: { id?: 'exports' }) {
  const { request } = useAuth(),
    lock = useRef(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false);
  async function download() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    setDone(false);
    try {
      const bytes = await createExportWorkbook(request);
      request.assertActive();
      const url = URL.createObjectURL(
        new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
      );
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `cartelites-export-${shopDateInput(new Date())}.xlsx`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDone(true);
    } catch (reason) {
      setError(
        `Aucun classeur partiel n’a été téléchargé. ${reason instanceof Error ? reason.message : 'La préparation a échoué.'}`,
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        title="Exports"
        description="Retrouvez vos données de gestion dans un classeur prêt à consulter."
      />
      <section className="detail-panel export-panel">
        <FileSpreadsheet size={32} aria-hidden="true" />
        <h2>Classeur de la boutique</h2>
        <p>Achats, ventes, échanges, stock, dépôts, commissions, reversements, soldes et contacts.</p>
        <p className="muted-note">
          Un fichier Excel, avec une feuille par rubrique, sur tout l’historique de la boutique.
        </p>
        <p className="muted-note">Sans filtre de période. Les coûts inconnus restent vides.</p>
        <p className="export-timing-note">
          Préparez le fichier entre deux opérations de caisse : des changements en cours peuvent
          apparaître pendant sa création.
        </p>
        <LoadState error={error} />
        <Button onClick={() => void download()} disabled={busy}>
          <Download aria-hidden="true" size={18} />
          {busy ? 'Préparation du classeur…' : 'Télécharger le classeur Excel'}
        </Button>
        {done && (
          <p role="status">Classeur Excel téléchargé. Retrouvez-le dans vos téléchargements.</p>
        )}
      </section>
    </>
  );
}
