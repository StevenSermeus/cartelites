import './receipt-signing.css';
import { SignatureSubmission } from '../../../../../packages/domain/src/signatureSubmission';
import { formatMoney, shopTimezone } from '../../shopFormat';
import { useEffect, useRef, useState } from 'react';
import { SignaturePad } from '../../components/forms/SignaturePad';
import { validSignature, type Signature } from '../../../../../packages/domain/src/signature';
import type { SignatoryProfile } from '../../receiptPdf';

type Request = <T = unknown>(path: string, init?: RequestInit) => Promise<T>;
type Kind = 'exchange' | 'purchase' | 'consignment' | 'consignment_return';
type Draft = {
  id: string;
  consent: string;
  pdfBase64: string;
  snapshot: {
    reference: string;
    representative?: { name: string; capacity: string };
    client: { name: string; email?: string };
  };
};
type Signed = {
  id: string;
  version?: number;
  signedAt?: number;
  emailStatus: string;
  emailError?: string;
  recipient?: string;
};
export const emailLabel = (status: string) =>
  ({
    accepted: 'Accepté par Brevo — réception non confirmée',
    pending: 'Pas encore envoyé',
    sending: 'Envoi en cours',
    not_configured: 'Brevo n’est pas configuré sur cette API',
    no_email: 'Adresse e-mail du client manquante',
    failed: 'E-mail non envoyé',
    unknown: 'Résultat de l’envoi incertain — vérifier Brevo avant de renvoyer',
  })[status] ?? status;
export const deliveryErrorLabel = (code?: string) =>
  ({
    account_inactive:
      'Le compte transactionnel Brevo n’est pas activé ou est suspendu. Demandez son activation à Brevo (contact@brevo.com).',
    unauthorized_ip: 'L’adresse IP du serveur doit être autorisée dans Brevo.',
    invalid_key: 'La clé API Brevo est refusée. Vérifiez la configuration du serveur.',
    permission_denied: 'La clé Brevo doit autoriser les e-mails transactionnels (Tous).',
    sender_invalid: 'L’expéditeur est refusé par Brevo. Vérifiez son adresse et son domaine.',
    quota_exceeded: 'Le quota Brevo est atteint. Réessayez lorsque des crédits seront disponibles.',
    recipient_invalid: 'Brevo refuse l’adresse du destinataire.',
    archive_unavailable:
      'Le PDF archivé est temporairement inaccessible. Aucun e-mail n’a pu être préparé.',
    provider_error: 'Brevo a refusé l’envoi. Consultez ses journaux avant de réessayer.',
    network_error: 'Le serveur n’a pas reçu de confirmation de Brevo.',
  })[code ?? ''] ?? '';
function pdfUrl(base64: string) {
  return URL.createObjectURL(
    new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], {
      type: 'application/pdf',
    }),
  );
}
export function parseSignaturePath(path: string): { kind: Kind; targetId: string } | null {
  const match =
    /^\/admin\/signature\/(exchange|purchase|consignment|consignment_return)\/([a-zA-Z0-9_-]+)\/?$/.exec(
      path,
    );
  return match ? { kind: match[1] as Kind, targetId: match[2] } : null;
}
export function ReceiptSigning({
  kind,
  targetId,
  allowSigning = true,
}: {
  kind: Kind;
  targetId: string;
  allowSigning?: boolean;
  request: Request;
}) {
  return (
    <a
      className="receipt-signing-link"
      href={`/admin/signature/${kind}/${encodeURIComponent(targetId)}`}
    >
      {allowSigning ? 'Signature et exemplaires →' : 'Consulter les exemplaires signés →'}
    </a>
  );
}
export function ReceiptSigningPage({
  kind,
  targetId,
  request,
}: {
  kind: Kind;
  targetId: string;
  request: Request;
}) {
  const submission = useRef(new SignatureSubmission());
  const [recovering, setRecovering] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const [error, setError] = useState(''),
    [step, setStep] = useState(0);
  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ block: 'center' });
      errorRef.current.focus();
    }
  }, [error]);
  const [draft, setDraft] = useState<Draft | null>(null),
    [url, setUrl] = useState('');
  const [company, setCompany] = useState<Signature>([]),
    [client, setClient] = useState<Signature>([]);
  const [profile, setProfile] = useState<SignatoryProfile | null>(null),
    [save, setSave] = useState(false);
  const [read, setRead] = useState(false),
    [accepted, setAccepted] = useState(false),
    [companyAccepted, setCompanyAccepted] = useState(false);
  const [signed, setSigned] = useState<Signed[]>([]),
    [completed, setCompleted] = useState<Signed | null>(null);
  const [delivery, setDelivery] = useState<{
    configured: boolean;
    fromEmail: string;
  } | null>(null);
  const [purchaseContext, setPurchaseContext] = useState<{
    reference: string;
    sellerName: string;
    items: { purchasePriceCents?: number | null }[];
  } | null>(null);
  const [purchaseStatus, setPurchaseStatus] = useState<string | null>(null);
  const needsProfile =
    profile && (!profile.firstName.trim() || !profile.lastName.trim() || !profile.capacity.trim());
  const canPrepare =
    (kind !== 'exchange' || signed.length === 0) &&
    (kind !== 'purchase' || (purchaseStatus !== null && purchaseStatus !== 'cancelled'));
  const back =
    kind === 'exchange'
      ? `/admin/exchanges?id=${encodeURIComponent(targetId)}`
      : kind === 'purchase'
        ? `/admin/purchases/${encodeURIComponent(targetId)}`
        : '/admin/consignments';
  const refresh = async () =>
    setSigned(
      await request<Signed[]>(`/receipts?kind=${kind}&targetId=${encodeURIComponent(targetId)}`),
    );
  useEffect(() => {
    void run(async () => {
      if (kind === 'purchase') {
        const purchase = await request<{
          status: string;
          reference: string;
          sellerName: string;
          items: { purchasePriceCents?: number | null }[];
        }>(`/purchases/${encodeURIComponent(targetId)}`);
        setPurchaseStatus(purchase.status);
        setPurchaseContext(purchase);
      }
      await refresh();
      setDelivery(await request('/receipts/delivery-config'));
      setProfile(await request<SignatoryProfile>('/auth/profile'));
    });
  }, [kind, targetId]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (draft) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, [draft]);
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opération impossible.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function prepare() {
    if (!canPrepare || submission.current.attempt) return;
    const p = await request<SignatoryProfile>('/auth/profile');
    setProfile(p);
    if (!p.firstName?.trim() || !p.lastName?.trim() || !p.capacity?.trim())
      throw new Error(
        'Complétez votre nom et votre qualité dans les paramètres du compte avant de signer.',
      );
    const d = await request<Draft>('/receipts/prepare', {
      method: 'POST',
      body: JSON.stringify({ kind, targetId }),
    });
    setDraft(d);
    setUrl(pdfUrl(d.pdfBase64));
    setCompany(p.signature ?? []);
    setClient([]);
    setRead(false);
    setAccepted(false);
    setCompanyAccepted(false);
    setSave(false);
    setStep(0);
    setCompleted(null);
  }
  async function sign() {
    if (!draft || !read || !accepted || !companyAccepted) return;
    if (!submission.current.attempt && save && profile)
      await request('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ ...profile, signature: company }),
      });
    try {
      const result = await submission.current.submit(
        draft.id,
        JSON.stringify({ company, client, accepted: true }),
        (attempt) =>
          request<Signed>(`/receipts/${attempt.id}/sign`, { method: 'POST', body: attempt.body }),
        listReceipts,
        (id) => request(`/receipts/${id}/pdf`),
      );
      await finish(result);
    } finally {
      setRecovering(!!submission.current.attempt);
    }
  }
  const listReceipts = () =>
    request<Signed[]>(`/receipts?kind=${kind}&targetId=${encodeURIComponent(targetId)}`);
  async function reconcile() {
    const row = await submission.current.reconcile(listReceipts, (id) =>
      request(`/receipts/${id}/pdf`),
    );
    if (row) await finish(row);
    else
      throw new Error(
        'Résultat toujours inconnu. Vérifiez à nouveau ou réessayez avec les mêmes signatures.',
      );
  }
  async function finish(result: Signed) {
    if (!draft) return;
    submission.current = new SignatureSubmission();
    setRecovering(false);
    setCompleted({ ...result, recipient: draft.snapshot.client.email });
    setDraft(null);
    setUrl('');
    setClient([]);
    setCompany([]);
    setStep(3);
    await refresh();
  }
  async function download(id: string) {
    const pdf = await request<{ pdfBase64: string; filename: string }>(`/receipts/${id}/pdf`);
    const link = document.createElement('a'),
      href = pdfUrl(pdf.pdfBase64);
    link.href = href;
    link.download = pdf.filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 30_000);
  }
  async function resend(row: Signed) {
    if (
      !window.confirm(
        `Envoyer cet exemplaire à ${row.recipient} ? Si le résultat précédent est incertain, vérifiez Brevo pour éviter un doublon.`,
      )
    )
      return;
    await run(async () => {
      const result = await request<{
        emailStatus: string;
        emailError?: string;
      }>(`/receipts/${row.id}/email`, { method: 'POST' });
      await refresh();
      if (completed?.id === row.id) setCompleted({ ...completed, ...result });
    });
  }
  const cancel = () => {
    if (window.confirm('Abandonner les signatures en cours ?')) {
      setDraft(null);
      setUrl('');
      setCompany([]);
      setClient([]);
      setStep(0);
    }
  };
  return (
    <main className="signing-page">
      <header className="signing-header">
        <div>
          <a href={back}>← Retour au dossier</a>
          <p className="signing-eyebrow">
            {kind === 'exchange'
              ? 'BORDEREAU D’ÉCHANGE'
              : kind === 'purchase'
                ? 'BORDEREAU DE RACHAT'
                : 'BON DE DÉPÔT-VENTE'}
          </p>
          <h1>Signature du document</h1>
        </div>
        {delivery?.configured && (
          <span className="signing-provider">Envoi par e-mail · {delivery.fromEmail}</span>
        )}
      </header>
      <ol className="signing-steps" aria-label="Étapes de signature">
        {['Lire le document', 'Signature boutique', 'Signature client', 'Exemplaire signé'].map(
          (name, index) => (
            <li key={name} aria-current={step === index ? 'step' : undefined}>
              <span>{index + 1}</span>
              {name}
            </li>
          ),
        )}
      </ol>
      {error && (
        <p ref={errorRef} tabIndex={-1} className="signing-alert" role="alert">
          {error}
          <br />
          {profile &&
          (!profile.firstName?.trim() || !profile.lastName?.trim() || !profile.capacity?.trim()) ? (
            <a href="/admin/settings/signature">Compléter mon profil de signataire</a>
          ) : recovering ? (
            'Les signatures sont figées. Vérifiez l’état avant toute autre action.'
          ) : (
            'Si le document a changé ou expiré, annulez et préparez une nouvelle version.'
          )}
        </p>
      )}
      {delivery && !delivery.configured && (
        <p className="signing-alert">
          L’envoi par e-mail est indisponible. Après signature, téléchargez l’original pour le
          remettre au client.
        </p>
      )}
      {purchaseContext && !draft && !completed && (
        <dl className="signing-context">
          <div>
            <dt>Client</dt>
            <dd>{purchaseContext.sellerName}</dd>
          </div>
          <div>
            <dt>Référence</dt>
            <dd>{purchaseContext.reference}</dd>
          </div>
          <div>
            <dt>Total du rachat</dt>
            <dd>
              {purchaseContext.items.length > 0 &&
              purchaseContext.items.every(
                (item) =>
                  typeof item.purchasePriceCents === 'number' &&
                  Number.isFinite(item.purchasePriceCents),
              )
                ? formatMoney(
                    purchaseContext.items.reduce((sum, item) => sum + item.purchasePriceCents!, 0),
                  )
                : 'Montant à compléter'}
            </dd>
          </div>
        </dl>
      )}
      {recovering && (
        <section className="signing-alert" role="status">
          <h2>
            {submission.current.signed
              ? 'Signature enregistrée, archivage à récupérer'
              : 'Résultat de signature incertain'}
          </h2>
          <p>
            Les tracés et les consentements sont conservés. Ne faites pas signer une nouvelle
            version. La vérification récupère l’original sans renvoyer d’e-mail.
          </p>
          <button disabled={busy} onClick={() => void run(reconcile)}>
            Vérifier et récupérer l’original
          </button>
          {!submission.current.signed && (
            <button disabled={busy} onClick={() => void run(sign)}>
              Réessayer avec les mêmes signatures
            </button>
          )}
        </section>
      )}
      {!draft && !completed && canPrepare && (
        <section className="signing-welcome">
          <h2>{needsProfile ? 'Votre identité boutique' : 'Vérifier et signer le bordereau'}</h2>
          <p>
            {needsProfile
              ? 'Renseignez votre nom et votre qualité avant de signer.'
              : 'Lisez le document, puis recueillez les deux signatures.'}
          </p>
          {needsProfile ? (
            <a className="signing-primary-link" href="/admin/settings/signature">
              Compléter mon profil
            </a>
          ) : (
            <button disabled={busy} onClick={() => void run(prepare)}>
              Préparer le document à signer
            </button>
          )}
        </section>
      )}
      {purchaseStatus === 'cancelled' && (
        <p className="signing-alert">
          Ce rachat est annulé. Ses exemplaires déjà signés restent consultables ci-dessous.
        </p>
      )}
      {draft && !recovering && (
        <section className="signing-workspace">
          <div className="signing-document-summary">
            <strong>{draft.snapshot.reference}</strong>
            <span>
              {draft.snapshot.client.name}
              {draft.snapshot.representative &&
                ` · Représentée par ${draft.snapshot.representative.name} (${draft.snapshot.representative.capacity})`}
            </span>
            <span>Copie à : {draft.snapshot.client.email || 'aucune adresse renseignée'}</span>
          </div>
          {step === 0 && (
            <>
              <h2>1. Vérifier le document</h2>
              <p>
                Contrôlez les articles, les montants, les conditions et l’adresse du destinataire
                avant de poursuivre.
              </p>
              <a href={url} target="_blank" rel="noreferrer">
                Ouvrir le PDF dans un autre onglet
              </a>
              <iframe className="signing-pdf" title="Document complet à vérifier" src={url} />
              <label className="signing-consent">
                <input
                  type="checkbox"
                  checked={read}
                  onChange={(e) => setRead(e.target.checked)}
                  disabled={busy}
                />
                Nous avons lu le document complet et vérifié les informations.
              </label>
              <div className="signing-actions">
                <button disabled={busy || !read} onClick={() => setStep(1)}>
                  Continuer vers ma signature →
                </button>
              </div>
            </>
          )}
          {step === 1 && (
            <>
              <h2>2. La signature de la boutique</h2>
              <p>
                {profile?.firstName} {profile?.lastName} · {profile?.capacity}
              </p>
              <p>
                Votre signature enregistrée est proposée ci-dessous. Vous pouvez la conserver ou la
                redessiner.
              </p>
              <SignaturePad
                label="Votre signature"
                value={company}
                onChange={(value) => {
                  setCompany(value);
                  setCompanyAccepted(false);
                }}
                disabled={busy}
              />
              <label className="signing-consent">
                <input
                  type="checkbox"
                  checked={save}
                  onChange={(e) => setSave(e.target.checked)}
                  disabled={busy}
                />
                Enregistrer cette signature pour les prochains documents
              </label>
              <label className="signing-consent">
                <input
                  type="checkbox"
                  checked={companyAccepted}
                  onChange={(e) => setCompanyAccepted(e.target.checked)}
                  disabled={busy}
                />
                Je confirme signer ce document pour la boutique.
              </label>
              <div className="signing-actions">
                <button className="secondary" disabled={busy} onClick={() => setStep(0)}>
                  Retour au document
                </button>
                <button
                  disabled={busy || !companyAccepted || !validSignature(company)}
                  onClick={() => setStep(2)}
                >
                  Faire signer le client →
                </button>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <h2>3. Au client de signer</h2>
              <p>
                {draft.snapshot.representative
                  ? `${draft.snapshot.representative.name} (${draft.snapshot.representative.capacity}), pour ${draft.snapshot.client.name}`
                  : draft.snapshot.client.name}
                , signez dans le cadre avec le stylet, la souris ou votre doigt.
              </p>
              <SignaturePad
                label="Signature du client"
                value={client}
                onChange={(value) => {
                  setClient(value);
                  setAccepted(false);
                }}
                disabled={busy}
              />
              <label className="signing-consent">
                <input
                  type="checkbox"
                  checked={accepted}
                  onChange={(e) => setAccepted(e.target.checked)}
                  disabled={busy}
                />
                {draft.consent}
              </label>
              <p>
                Un original sera conservé, puis son envoi à{' '}
                <strong>
                  {draft.snapshot.client.email || 'aucune adresse — remise manuelle nécessaire'}
                </strong>{' '}
                sera tenté.{' '}
                {kind === 'exchange'
                  ? 'Les mouvements de cet échange sont déjà enregistrés ; la signature complète son dossier.'
                  : kind === 'consignment_return'
                    ? 'La signature retire les articles restitués du stock.'
                    : kind === 'consignment'
                      ? 'Le contrat signé et archivé rend les articles disponibles à la vente.'
                      : 'La validation du stock reste distincte.'}
              </p>
              <div className="signing-actions">
                <button className="secondary" disabled={busy} onClick={() => setStep(1)}>
                  Retour à ma signature
                </button>
                <button
                  disabled={
                    busy || !accepted || !validSignature(client) || !validSignature(company)
                  }
                  onClick={() => void run(sign)}
                >
                  {busy ? 'Archivage et envoi…' : 'Signer et envoyer l’exemplaire'}
                </button>
              </div>
            </>
          )}
          <button className="secondary signing-cancel" disabled={busy} onClick={cancel}>
            Annuler la signature en cours
          </button>
        </section>
      )}
      {completed && (
        <section className="signing-complete">
          <h2>Le document signé est conservé.</h2>
          <p>Les deux signatures sont intégrées à l’original PDF.</p>
          <div
            className={completed.emailStatus === 'accepted' ? 'signing-delivery' : 'signing-alert'}
            role="status"
          >
            <strong>{emailLabel(completed.emailStatus)}</strong>
            <p>{deliveryErrorLabel(completed.emailError)}</p>
            <p>Destinataire : {completed.recipient || 'non renseigné'}</p>
          </div>
          <button disabled={busy} onClick={() => void run(() => download(completed.id))}>
            Télécharger le PDF signé
          </button>
          <a href={back}>Revenir au dossier</a>
        </section>
      )}
      {!draft && (
        <section className="signing-archives">
          <h2>Exemplaires déjà signés</h2>
          {!signed.length && <p>Aucun exemplaire signé pour ce dossier.</p>}
          {signed.map((row) => (
            <article className="signing-archive" key={row.id}>
              <div>
                <h3>
                  {row.version ? `Version ${row.version} · ` : ''}
                  {new Date(row.signedAt!).toLocaleString('fr-BE', { timeZone: shopTimezone })}
                </h3>
                <p>{row.recipient || 'Adresse e-mail manquante'}</p>
                <strong>{emailLabel(row.emailStatus)}</strong>
                {row.emailError && <p role="status">{deliveryErrorLabel(row.emailError)}</p>}
              </div>
              <div className="signing-archive-actions">
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() => void run(() => download(row.id))}
                >
                  Télécharger l’original
                </button>
                <button disabled={busy || !row.recipient} onClick={() => void resend(row)}>
                  Envoyer / renvoyer
                </button>
              </div>
            </article>
          ))}
          {completed && canPrepare && (
            <button className="secondary" disabled={busy} onClick={() => void run(prepare)}>
              Préparer une nouvelle version
            </button>
          )}
        </section>
      )}
    </main>
  );
}
