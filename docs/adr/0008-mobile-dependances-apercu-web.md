# 0008 — Mobile : styles natifs, biométrie et aperçu web pour les tests

**Statut** : Accepté (validé par Le Krab le 18/12/2026) · **Date** : 2026-12-18

## Contexte

La phase 4 livre l'application mobile Expo. Trois besoins ne sont pas couverts par les ADR existants :

1. déverrouiller l'app par biométrie (US-8.1) et donner un retour haptique à l'ajout rapide ;
2. tester les parcours mobiles en CI, alors qu'aucun émulateur iOS ou Android n'est disponible ;
3. l'ADR 0007 prévoyait NativeWind pour le style mobile.

## Décision

- **Biométrie et haptique** : `expo-local-authentication` et `expo-haptics`, modules officiels Expo, versions alignées sur le SDK 58. Face ID est déclaré dans `app.json` (`faceIDPermission`).
- **Aperçu web pour les tests** : `react-native-web`, `react-dom` et `@expo/metro-runtime` (versions du SDK). L'app est exportée en web statique (`expo export -p web`) et testée par Playwright sur un écran de téléphone. Les écarts web / natif passent par des fichiers `.web.ts` : sur le web, pas de SecureStore ni de biométrie, cookie de session `HttpOnly`.
- **Outils de CI figés** : `serve` et `wait-on` en dépendances de développement exactes de `e2e`, au lieu de `npx` sans version.
- **Style mobile** : `StyleSheet` de React Native avec les jetons de `packages/design-tokens`, à la place de NativeWind. Moins de configuration (pas de Babel ni de Tailwind côté Metro), même source de couleurs et d'espacements que le Web. Pas encore de graphiques sur mobile, donc pas de Victory Native pour l'instant.

## Conséquences

- L'aperçu web ne remplace pas un test sur appareil : biométrie, écran de confidentialité, haptique et ajustement des polices restent à vérifier sur iOS et Android (Expo Go ou build de développement) avant publication.
- L'origine `http://localhost:8081` s'ajoute à `TRUSTED_ORIGINS` en développement et en CI seulement ; la configuration de production refuse déjà les origines `http://` et `localhost`.
- Si l'équipe veut plus tard des classes Tailwind sur mobile, NativeWind pourra être ajouté sans toucher aux jetons.
