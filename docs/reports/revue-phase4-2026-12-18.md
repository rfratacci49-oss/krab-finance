# Revue de la phase 4 — Application mobile (18/12/2026)

## Revues croisées

| Sujet                                    | Auteur            | Valideurs                       | Résultat                                                                                                                                                                    |
| ---------------------------------------- | ----------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Écrans et composants mobiles             | mobile-developer  | ux-designer                     | 3 bloquants et 5 points importants corrigés (ajout en 3 gestes, panneau de sous-catégories, signe des montants, puces, onglet Ajouter, fiche transaction, barres en sombre) |
| Session, verrou biométrique, déconnexion | mobile-developer  | security-auditor, code-reviewer | Aucun critique ; verrou désormais fermé en cas d'erreur, couvrant les fenêtres ouvertes, écran de confidentialité, Face ID déclaré, déconnexion serveur d'abord             |
| Isolation des procédures de la phase 3   | backend-developer | security-auditor                | Saine ; filtres utilisateur ajoutés en défense en profondeur (projets, sous-catégories, catégories de projet)                                                               |
| Parcours                                 | qa-engineer       | —                               | 16 tests e2e (11 Web, 5 mobile) et 86 tests unitaires et d'intégration verts                                                                                                |

## Autres corrections

- Une transaction ne peut plus se rembourser elle-même (test ajouté).
- Les erreurs internes de l'API sont journalisées sans paramètres SQL.
- `serve` et `wait-on` sont figés dans le lockfile au lieu d'être téléchargés par la CI.

## Points ouverts

- Vérifier sur un vrai téléphone : biométrie, écran de confidentialité, retour haptique, taille des textes.
- Protection contre les captures d'écran Android (`expo-screen-capture`, nouvelle dépendance à valider).
- Purge du trousseau iOS après réinstallation.
- Tests unitaires mobiles (jest-expo, nouvelle dépendance à valider).
- API : `transaction.get`, catégories récentes côté serveur, modification partielle d'une transaction.
- Signe moins : le Web et la liste mobile affichent « - », l'ajout rapide « − » ; à harmoniser dans `formatMoney`.
- Modification concurrente Web / mobile : le dernier enregistrement l'emporte.
