export type ConsignmentItem = {
  _id: string;
  name: string;
  productType: 'card' | 'sealed' | 'other';
  description?: string;
  series?: string;
  identifier?: string;
  language?: string;
  condition?: string;
  askingPriceCents: number;
  agreedPriceCents?: number;
  commissionRateBps: number;
  status: string;
  events?: {
    _id: string;
    kind: string;
    occurredAt: number;
    authorizationNote?: string;
    askingPriceCents?: number;
    commissionRateBps?: number;
  }[];
  photos?: { _id: string; filename: string }[];
};
export type Consignment = {
  _id: string;
  sellerId: string;
  sellerName: string;
  reference: string;
  occurredAt: number;
  dueAt?: number;
  notes?: string;
  flowVersion?: number;
  contractStatus?: 'awaiting_signature' | 'signed';
  contractRevision?: number;
  contractTerms?: { version: string; text: string };
  items: ConsignmentItem[];
};
export type ConsignmentBalances = {
  balances: {
    sellerId: string;
    sellerName: string;
    earnedCents: number;
    paidCents: number;
    balanceCents: number;
  }[];
  payments: {
    _id: string;
    sellerId: string;
    sellerName: string;
    amountCents: number;
    occurredAt: number;
    method: string;
    reference?: string;
  }[];
};
