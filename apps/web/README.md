# Interface web

Navigation de gestion : `/admin/dashboard`. Site public : `/boutique`.
Les pages de gestion utilisent la session de l’API Hono et les lectures Convex.
Le catalogue public reste accessible sans connexion. Les formulaires effectuent
des opérations réelles : utiliser une instance de test pour les essais.

## Organisation

- `navigation/` : routes React Router, registre des pages et icônes.
- `layouts/` : structure de gestion responsive, site public, sections et parcours rachat.
- `pages/` : pages par domaine (vente, stock, rachats, dépôts, contacts, documents,
  réglages, exports). Chaque domaine peut recevoir son propre contenu sans modifier le layout.
- `components/workspace/` : recherche, liens de navigation, cartes de destination,
  titres et récapitulatif du rachat.
- `components/ui/` : primitives shadcn officielles.
- `features/` : formulaires, détails et parcours métier par domaine.
- `providers/` et `hooks/` : session, apparence, brouillons, panier, lectures et reprise des opérations.
- `@tcg-marge/navigation` : destinations et hiérarchie communes au web et au mobile.
- `lib/` et les modules métier existants : calculs, documents, transport et récupération.

Les recherches de rubrique utilisent l’URL (`?q=`). La recherche du bandeau permet
de rejoindre une destination. Le navigateur conserve les retours/avances et les
liens directs. Le serveur de production doit servir `index.html` pour les routes
frontend inconnues ; le proxy `/c/` reste réservé aux pages publiques de l’API.

## Développement

```sh
pnpm --filter @tcg-marge/web dev
pnpm --filter @tcg-marge/web typecheck
pnpm --filter @tcg-marge/web build
pnpm dlx shadcn@latest add <composant> --cwd apps/web
```

shadcn utilise Nova, Radix et Tailwind CSS 4. Configuration dans `components.json`,
thème dans `src/index.css`, alias `@/` vers `src`. La maquette dans
`output/experience-prototype` reste la référence, sans modification.

Les brouillons de rachat et le panier sont sauvegardés par compte dans le navigateur.
Une opération envoyée conserve son identifiant et ses données pour une reprise sans doublon.
Les exports Excel sont générés uniquement après lecture de toutes les pages.
