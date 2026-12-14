import type { ReceiptSignatures } from './signature.js';
import { createConsignmentDocumentPdf } from './consignmentDocument.js';
import type { receiptIdentity } from '../receiptIdentity.js';
export type ExchangeReceipt = {
  representative?: { name: string; capacity: string };
  signatory?: { firstName: string; lastName: string; capacity: string };
  signatures?: ReceiptSignatures;
  signatureRequired?: boolean;
  reference: string;
  occurredAt: number;
  client: { name: string; email?: string; phone?: string; address?: string; vatNumber?: string };
  outgoing: {
    name: string;
    quantity: number;
    valueCents: number;
    series?: string;
    identifier?: string;
  }[];
  incoming: {
    name: string;
    quantity: number;
    valueCents: number;
    series?: string;
    identifier?: string;
  }[];
  direction: 'none' | 'received' | 'paid';
  cashCents: number;
  bankCents: number;
};
const money = (n: number) => `${(n / 100).toFixed(2).replace('.', ',')} EUR`;
/** Customer copy intentionally excludes acquisition costs and resale targets. */
export function createExchangeReceiptPdf(
  exchange: ExchangeReceipt,
  identity: typeof receiptIdentity,
) {
  return createConsignmentDocumentPdf(
    {
      title: 'Bordereau d’échange',
      signatureRequired: true,
      signatory: exchange.signatory,
      signatures: exchange.signatures,
      clientSignatory: exchange.representative
        ? `${exchange.representative.name} - ${exchange.representative.capacity} - pour ${exchange.client.name}`
        : exchange.client.name,
      keepLinesTogether: true,
      clientLabel: exchange.client.vatNumber ? 'Entreprise' : 'Client',
      reference: exchange.reference,
      occurredAt: exchange.occurredAt,
      client: exchange.client,
      lines: [
        {
          label: 'Identité du client',
          detail: [
            exchange.client.name,
            exchange.representative
              ? `Représentée par : ${exchange.representative.name} (${exchange.representative.capacity})`
              : undefined,
            exchange.client.address,
            exchange.client.email,
            exchange.client.phone,
            exchange.client.vatNumber ? `TVA : ${exchange.client.vatNumber}` : 'Particulier',
          ]
            .filter(Boolean)
            .join(' | '),
        },
        ...exchange.outgoing.map((l) => ({
          label: `DONNÉ PAR LA BOUTIQUE : ${l.quantity} x ${l.name}`,
          detail: `${[l.series, l.identifier].filter(Boolean).join(' / ')} | Valeur de trade du lot : ${money(l.valueCents)}`,
        })),
        ...exchange.incoming.map((l) => ({
          label: `REÇU PAR LA BOUTIQUE : ${l.quantity} x ${l.name}`,
          detail: `${[l.series, l.identifier].filter(Boolean).join(' / ')} | Valeur de trade du lot : ${money(l.valueCents)}`,
        })),
      ],
      totals: [
        `Valeur donnée : ${money(exchange.outgoing.reduce((n, l) => n + l.valueCents, 0))}`,
        `Valeur reçue : ${money(exchange.incoming.reduce((n, l) => n + l.valueCents, 0))}`,
        exchange.direction === 'none'
          ? 'Aucun complément de paiement.'
          : `Complément ${exchange.direction === 'received' ? 'reçu' : 'versé'} par la boutique : ${money(exchange.cashCents + exchange.bankCents)}`,
        `Espèces : ${money(exchange.cashCents)} | Virement : ${money(exchange.bankCents)}`,
      ],
      notes: ['Ce bordereau récapitule les articles échangés et les paiements enregistrés.'],
    },
    identity.logo,
    identity,
  );
}
