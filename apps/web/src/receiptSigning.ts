type Kind = "purchase" | "consignment" | "consignment_return";
export const emailLabel = (status: string) =>
  ({
    accepted: "Accepté par Brevo — réception non confirmée",
    pending: "Pas encore envoyé",
    sending: "Envoi en cours",
    not_configured: "Brevo n’est pas configuré sur cette API",
    no_email: "Adresse e-mail du client manquante",
    failed: "E-mail non envoyé",
    unknown: "Résultat de l’envoi incertain — vérifier Brevo avant de renvoyer",
  })[status] ?? status;
export const deliveryErrorLabel = (code?: string) =>
  ({
    account_inactive:
      "Le compte transactionnel Brevo n’est pas activé ou est suspendu. Demandez son activation à Brevo (contact@brevo.com).",
    unauthorized_ip: "L’adresse IP du serveur doit être autorisée dans Brevo.",
    invalid_key:
      "La clé API Brevo est refusée. Vérifiez la configuration du serveur.",
    permission_denied:
      "La clé Brevo doit autoriser les e-mails transactionnels (Tous).",
    sender_invalid:
      "L’expéditeur est refusé par Brevo. Vérifiez son adresse et son domaine.",
    quota_exceeded:
      "Le quota Brevo est atteint. Réessayez lorsque des crédits seront disponibles.",
    recipient_invalid: "Brevo refuse l’adresse du destinataire.",
    archive_unavailable:
      "Le PDF archivé est temporairement inaccessible. Aucun e-mail n’a pu être préparé.",
    provider_error:
      "Brevo a refusé l’envoi. Consultez ses journaux avant de réessayer.",
    network_error: "Le serveur n’a pas reçu de confirmation de Brevo.",
  })[code ?? ""] ?? "";
export function parseSignaturePath(
  path: string,
): { kind: Kind; targetId: string } | null {
  const match =
    /^\/admin\/signature\/(purchase|consignment|consignment_return)\/([a-zA-Z0-9_-]+)\/?$/.exec(
      path,
    );
  return match ? { kind: match[1] as Kind, targetId: match[2] } : null;
}
