/** Query fields shared by the stock, sale picker and label preparation screens. */
export const stockFilterChoices = [
  {
    key: 'tcg',
    label: 'Jeu',
    options: [
      ['all', 'Tous'],
      ['pokemon', 'Pokémon'],
      ['riftbound', 'Riftbound'],
      ['other', 'Autres'],
    ],
  },
  {
    key: 'productType',
    label: 'Type',
    options: [
      ['all', 'Tous'],
      ['card', 'Cartes'],
      ['sealed', 'Scellés'],
      ['other', 'Autres'],
    ],
  },
  {
    key: 'origin',
    label: 'Origine',
    options: [
      ['all', 'Toutes'],
      ['purchase', 'Rachats'],
      ['supplier', 'Fournisseurs'],
      ['consignment', 'Dépôts'],
    ],
  },
  {
    key: 'visibility',
    label: 'Catalogue',
    options: [
      ['all', 'Toute visibilité'],
      ['visible', 'Visible'],
      ['hidden', 'Masqué'],
    ],
  },
  {
    key: 'price',
    label: 'Prix de vente',
    options: [
      ['all', 'Tous'],
      ['missing', 'Sans prix'],
      ['set', 'Avec prix'],
    ],
  },
  {
    key: 'valuation',
    label: 'Bilan',
    options: [
      ['all', 'Tous'],
      ['included', 'Inclus'],
      ['excluded', 'Exclus de la valorisation'],
    ],
  },
  {
    key: 'gradingStatus',
    label: 'Gradation',
    options: [
      ['all', 'Toutes'],
      ['graded', 'Gradées'],
      ['ungraded', 'Non gradées'],
    ],
  },
  {
    key: 'label',
    label: 'Étiquettes',
    options: [
      ['all', 'Toutes'],
      ['toPrint', 'À imprimer'],
      ['toReprint', 'À réimprimer'],
      ['upToDate', 'À jour'],
      ['sold', 'Vendues'],
    ],
  },
] as const;
export const stockFilterText = [
  { key: 'series', label: 'Série / extension' },
  { key: 'gradingCompany', label: 'Société de gradation' },
  { key: 'gradingText', label: 'Note ou mention de gradation' },
] as const;
export type StockFilterValues = Record<string, string>;
