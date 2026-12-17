# 0007 — UI : Tailwind + shadcn/ui, NativeWind, Recharts / Victory Native

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Interface moderne, sobre, accessible, thèmes clair/sombre, cohérente entre Web et Mobile, avec graphiques interactifs.

## Décision

- Tokens communs dans `packages/design-tokens` (couleurs sémantiques : revenu, dépense, transfert, alerte ; échelles d'espacement ; typographie).
- Web : Tailwind CSS v4 + shadcn/ui (Radix, accessible) + Recharts (graphiques shadcn).
- Mobile : NativeWind (classes Tailwind) + composants maison ; Victory Native (Skia) pour les graphiques.

## Conséquences

- ✅ Même vocabulaire visuel des deux côtés, composants possédés par le projet.
- ⚠️ Pas de composant unique Web/Mobile (volontaire : on partage les tokens et la logique, pas le rendu).
