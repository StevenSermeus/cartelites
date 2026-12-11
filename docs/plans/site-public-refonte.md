# Refonte du site public Cartélites

## Objectif

Rendre le site public (`apps/web`, routes sous `PublicLayout`) plus attrayant et plus vendeur, en reprenant l'identité de l'app mobile : dégradé or chaud, cartes translucides, coins très arrondis, navigation en pilule. Le back-office `/admin` n'est pas concerné.

## Périmètre

| Route | Fichier principal |
| --- | --- |
| `/boutique` (accueil) | `features/public/BuybackPage.tsx` (`ShopPage`), `FeaturedCards.tsx` |
| `/convention`, `/convention/:id` | `pages/CataloguePage.tsx`, `features/catalogue/*`, `features/public/PublicProductDetail.tsx` |
| `/sets`, `/collections` | `features/card-catalog/*` |
| `/rachat`, `/depot-vente` | `features/public/BuybackPage.tsx` |
| `/connexion`, `/mot-de-passe-oublie`, `/reinitialisation` | `pages/ConnectionPage.tsx`, `pages/PasswordResetPage.tsx` |
| Mentions légales, 404, pied de page | `features/public/LegalPages.tsx`, `pages/NotFoundPage.tsx` |
| Coque | `layouts/PublicLayout.tsx`, `features/public/public-information.css` |

## Principes

- Les textes, les fourchettes affichées (70–90 %, 15–30 %), les mentions juridiques et le comportement (aucun paiement en ligne, contact par e-mail) restent identiques. On change la présentation, pas les promesses.
- Aucune nouvelle dépendance, aucune image inventée : les visuels viennent du vrai stock (`/catalogue`) ou du logo `/branding/logo.png`.
- Clair et sombre via les tokens existants de `index.css`, plus quelques tokens publics (`--public-backdrop`, `--public-card`, `--public-hairline`) alignés sur `apps/mobile/src/theme/usePalette.ts`.
- Mobile d'abord (375 px), puis tablette et bureau (≥ 1120 px).
- Accessibilité conservée : lien d'évitement, `aria-current`, focus visibles, contrastes AA, `prefers-reduced-motion`.

## Plan

1. **Fondations visuelles.** Fond dégradé or sur la coque publique, tokens publics, échelle typographique (titres plus grands et plus serrés), styles partagés : carte translucide, bouton pilule, puce (« chip »), en-tête de section.
2. **En-tête et pied de page.** En-tête collant et translucide avec le vrai logo, navigation en pilule et un CTA « Faire estimer ». Menu compact sur mobile. Pied de page en colonnes : navigation, contact, réseaux sociaux, mentions légales.
3. **Accueil `/boutique`.** Hero à deux colonnes (accroche et CTA à gauche, mosaïque inclinée de 3 cartes réelles du stock à droite), bandeau de réassurance (estimation expliquée, document signé, sans engagement), trois cartes de parcours (Découvrir, Vendre, Confier), vitrine « Nouveautés » élargie, bloc contact.
4. **Rachat et dépôt-vente.** Hero avec une grande carte de chiffres (fourchette), étapes en frise verticale numérotée toujours visible au lieu de l'onglet à 4 boutons, FAQ en accordéon stylé, CTA final collant sur mobile.
5. **Catalogue `/convention`.** Barre de recherche proéminente, filtres en puces, grille de cartes avec effet de survol, prix mis en avant, états vides ou en chargement soignés (squelettes). Fiche produit : grande image, bloc prix et référence, CTA contact.
6. **Extensions `/sets`.** Couvertures en grille cohérente avec le catalogue.
7. **Authentification et pages secondaires.** Carte centrée sur fond dégradé, 404 illustrée par le logo, pages légales lisibles (largeur de lecture, sommaire).
8. **Vérification.** `pnpm --filter @tcg-marge/web typecheck`, `pnpm --filter @tcg-marge/web build`, `pnpm check` sur les fichiers modifiés, `pnpm test`.
