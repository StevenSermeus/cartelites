import type { PageId, PrimaryPage } from '@tcg-marge/navigation';
export type Segment = { id: PageId; label: string };
export const tabSegments: Partial<Record<PrimaryPage, Segment[]>> = {
  sell: [
    { id: 'sell', label: 'Articles' },
    { id: 'cart', label: 'Panier' },
  ],
  stock: [
    { id: 'stock', label: 'Articles' },
    { id: 'inventory', label: 'Entrées / sorties' },
    { id: 'labels', label: 'Étiquettes' },
  ],
  activity: [
    { id: 'activity', label: 'Tout' },
    { id: 'salesHistory', label: 'Ventes' },
    { id: 'purchaseHistory', label: 'Rachats' },
    { id: 'conflicts', label: 'À régulariser' },
  ],
};
