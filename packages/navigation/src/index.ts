export const pages = {
  exchanges: { title: 'Échanges', path: '/admin/exchanges', description: 'Articles donnés, articles reçus et complément de paiement.' },
  cashbook: {
    title: 'Caisse',
    path: '/admin/cashbook',
    description: 'Espèces, banque et solde de votre journée.',
  },
  bilan: {
    title: 'Bilan',
    path: '/admin/bilan',
    description: 'Cash, stock, ventes et bénéfice de la boutique.',
  },
  capital: {
    title: 'Capital investi',
    path: '/admin/capital',
    description: 'L’argent mis dans la boutique face au stock et à la trésorerie.',
    parent: 'bilan',
  },
  home: {
    title: 'Aujourd’hui',
    path: '/admin/dashboard',
    description: 'Votre boutique, en un coup d’œil.',
  },
  sell: {
    title: 'Vendre',
    path: '/admin/sales',
    description: 'Retrouvez un article et préparez votre vente.',
    search: 'Rechercher dans le stock',
  },
  stock: {
    title: 'Stock',
    path: '/admin/stock',
    description: 'Tous vos articles, au même endroit.',
    search: 'Nom, série ou numéro de carte',
  },
  activity: {
    title: 'Activité',
    path: '/admin/activity',
    description: 'Retrouvez chaque opération et son histoire.',
    search: 'Rechercher une opération',
  },
  more: {
    title: 'Plus',
    path: '/admin/more',
    description: 'Les personnes, les documents et les réglages de votre boutique.',
  },
  purchases: {
    title: 'Rachats',
    path: '/admin/purchases',
    description: 'Vos rachats et les dossiers à reprendre.',
    search: 'Contact ou référence du rachat',
  },
  purchaseContact: {
    title: 'Nouveau rachat',
    path: '/admin/purchases/new/contact',
    description: 'Commencez par choisir le contact.',
    parent: 'purchases',
    search: 'Rechercher un contact',
  },
  purchaseCards: {
    title: 'Cartes et estimation',
    path: '/admin/purchases/new/cards',
    description: 'Recherchez les cartes, puis ajustez leur prix au même endroit.',
    parent: 'purchases',
    search: 'Nom, série ou numéro de carte',
  },
  purchaseReview: {
    title: 'Vérifier le rachat',
    path: '/admin/purchases/new/review',
    description: 'Vérifiez les cartes et le montant avant de créer le dossier.',
    parent: 'purchases',
  },
  deposits: {
    title: 'Dépôts-ventes',
    path: '/admin/consignments',
    description: 'Accords, articles confiés et reversements.',
    search: 'Déposant ou référence',
  },
  newDeposit: {
    title: 'Nouveau dépôt',
    path: '/admin/consignments/new',
    description: 'Préparez un nouvel accord avec un déposant.',
    parent: 'deposits',
    search: 'Rechercher un déposant',
  },
  payouts: {
    title: 'Reversements',
    path: '/admin/consignments/payouts',
    description: 'Les montants à reverser et leur historique.',
    parent: 'deposits',
    search: 'Rechercher un déposant',
  },
  contacts: {
    title: 'Contacts',
    path: '/admin/clients',
    description: 'Clients, vendeurs et fournisseurs.',
    search: 'Nom, e-mail ou téléphone',
  },
  documents: {
    title: 'Documents',
    path: '/admin/documents',
    description: 'Vos justificatifs, signatures et envois.',
    search: 'Contact ou référence du document',
  },
  inventory: {
    title: 'Entrées et sorties',
    path: '/admin/inventory-operations',
    description: 'Réceptions fournisseur, dons et ajustements du stock.',
    parent: 'stock',
    search: 'Rechercher une opération de stock',
  },
  labels: {
    title: 'Étiquettes',
    path: '/admin/stock/labels',
    description: 'Préparez et retrouvez vos impressions.',
    parent: 'stock',
    search: 'Rechercher un article à étiqueter',
  },
  salesHistory: {
    title: 'Historique des ventes',
    path: '/admin/sales/history',
    description: 'Ventes, encaissements et annulations.',
    parent: 'activity',
    search: 'Article, client ou référence',
  },
  purchaseHistory: {
    title: 'Historique des rachats',
    path: '/admin/purchase-history',
    description: 'Tous les dossiers de rachat.',
    parent: 'activity',
    search: 'Contact ou référence du rachat',
  },
  conflicts: {
    title: 'À régulariser',
    path: '/admin/sales/conflicts',
    description: 'Les ventes qui demandent votre attention.',
    parent: 'activity',
  },
  cart: {
    title: 'Panier',
    path: '/admin/sales/cart',
    description: 'Vérifiez les articles avant de finaliser la vente.',
    parent: 'sell',
  },
  exports: {
    title: 'Exports',
    path: '/admin/exports',
    description: 'Vos données de gestion et de comptabilité.',
  },
  settings: {
    title: 'Réglages',
    path: '/admin/settings',
    description: 'Votre compte et les préférences de la boutique.',
  },
  account: {
    title: 'Compte et connexion',
    path: '/admin/settings/account',
    description: 'Votre connexion et la sécurité du compte.',
    parent: 'settings',
  },
  signature: {
    title: 'Signature',
    path: '/admin/settings/signature',
    description: 'Votre identité et votre signature pour les documents.',
    parent: 'settings',
  },
  appearance: {
    title: 'Apparence',
    path: '/admin/settings/appearance',
    description: 'Un affichage adapté à vos préférences.',
    parent: 'settings',
  },
  finance: {
    title: 'Capital et hypothèses',
    path: '/admin/settings/finance',
    description: 'Capital, frais payés, réserve et hypothèses de revente du bilan.',
    parent: 'settings',
  },
  grading: {
    title: 'Sociétés de gradation',
    path: '/admin/settings/grading',
    description: 'Les sociétés utilisées pour vos cartes gradées.',
    parent: 'settings',
  },
  cardmarket: {
    title: 'Cardmarket',
    path: '/admin/settings/cardmarket',
    description: 'Comptes de collecte, rythme des requêtes et diagnostic du service Cardmarket.',
    parent: 'settings',
  },
} as const;
export type PageId = keyof typeof pages;
export type Page = {
  title: string;
  path: string;
  description: string;
  parent?: PageId;
  search?: string;
};
export const primaryPages = ['home', 'sell', 'stock', 'activity', 'more'] as const;
export type PrimaryPage = (typeof primaryPages)[number];
export const shopPages: PageId[] = [
  'cashbook',
  'bilan',
  'purchases',
  'exchanges',
  'deposits',
  'contacts',
  'documents',
  'exports',
  'settings',
];
export const purchaseSteps: PageId[] = ['purchaseContact', 'purchaseCards', 'purchaseReview'];
export const pageLinks: Partial<Record<PageId, PageId[]>> = {
  home: ['sell', 'purchaseContact', 'newDeposit', 'stock', 'activity'],
  sell: ['cart', 'exchanges', 'salesHistory'],
  stock: ['inventory', 'labels'],
  activity: ['salesHistory', 'purchaseHistory', 'exchanges', 'conflicts'],
  more: shopPages,
  purchases: ['purchaseContact', 'exchanges', 'purchaseHistory'],
  deposits: ['newDeposit', 'payouts'],
  settings: ['account', 'signature', 'appearance', 'grading', 'finance'],
  bilan: ['capital'],
  cart: ['sell'],
  exports: ['documents'],
};
export function primaryFor(id: PageId): PrimaryPage {
  const page: Page = pages[id];
  if (page.parent) return primaryFor(page.parent);
  return (primaryPages as readonly string[]).includes(id) ? (id as PrimaryPage) : 'more';
}
export function pageFromPath(path: string): PageId | undefined {
  const normalized = path.replace(/\/+$/, '') || '/';
  const exact = (Object.keys(pages) as PageId[]).find((id) => pages[id].path === normalized);
  if (exact) return exact;
  const detailParents: [RegExp, PageId][] = [
    [/^\/admin\/clients\/[^/]+(?:\/edit)?$/, 'contacts'],
    [/^\/admin\/stock\/[^/]+(?:\/edit)?$/, 'stock'],
    [/^\/admin\/purchases\/[^/]+$/, 'purchases'],
    [/^\/admin\/sales\/(?:history\/)?[^/]+$/, 'salesHistory'],
    [/^\/admin\/signature\/exchange\/[^/]+$/, 'exchanges'],
    [/^\/admin\/signature\/purchase\/[^/]+$/, 'purchases'],
    [/^\/admin\/signature\/[^/]+\/[^/]+$/, 'documents'],
    [/^\/admin\/consignments\/[^/]+$/, 'deposits'],
    [/^\/admin\/documents\/[^/]+$/, 'documents'],
  ];
  return detailParents.find(([pattern]) => pattern.test(normalized))?.[1];
}
