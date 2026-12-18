# Rapport de tests — Phase 5 (18/12/2026)

## En bref

- **Tous les tests automatiques sont verts** : 214 tests unitaires et d'intégration (5 paquets) et 16 parcours de bout en bout (11 Web, 5 mobile).
- Les **règles qui protègent tes chiffres** sont vérifiées : calculs au centime, pas de double comptage, transferts et ajustements neutres, remboursements, ventilations, budgets, reports, isolation entre utilisateurs, écritures simultanées.
- **Pas encore vérifié automatiquement** : la biométrie et l'écran de confidentialité sur un vrai téléphone, les composants Web pris isolément, la tenue en charge.
- **À noter** : la détection des modifications concurrentes existe côté serveur, mais ni le Web ni le mobile ne l'utilisent encore (voir recommandations).

## 1. Résultats

Commande : `pnpm test` (avec la base PostgreSQL locale), exécutée le 18/12/2026. 5 tâches sur 5 réussies, aucun cache.

| Paquet             | Ce qu'il contient                                      | Fichiers | Tests   | Résultat |
| ------------------ | ------------------------------------------------------ | -------- | ------- | -------- |
| `@krab/domain`     | Règles financières pures (montants, budgets, périodes) | 4        | 52      | vert     |
| `@krab/api`        | API sur une vraie base PostgreSQL                      | 3        | 44      | vert     |
| `@krab/db`         | Garde-fous de la base (contraintes, déclencheurs)      | 1        | 7       | vert     |
| `@krab/validation` | Contrôle des saisies                                   | 1        | 8       | vert     |
| `@krab/mobile`     | Logique de l'application mobile                        | 3        | 103     | vert     |
| **Total**          |                                                        | **12**   | **214** | **vert** |

Parcours de bout en bout (Playwright, résultat transmis par le qa-engineer) : **16/16 verts**.

| Projet | Environnement                                  | Parcours |
| ------ | ---------------------------------------------- | -------- |
| Web    | Navigateur de bureau                           | 11       |
| Mobile | Aperçu web de l'app Expo, écran Pixel 7 simulé | 5        |

## 2. Ce que couvrent les tests, règle par règle

| Règle                                     | Vérifiée par                                                                                                                                                                                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Centimes entiers, jamais de flottants** | `money.test.ts` : 0,10 + 0,20 = 0,30 exactement, arrondi bancaire, répartition sans perte de centime ; `invariants.test.ts` : montants exacts au-delà de 2^53 ; e2e « patrimoine en centimes exacts », « solde au centime »                                                                       |
| **Pas de double comptage**                | `transactions.test.ts` (dépense affectée à un projet comptée une fois) ; `finance.test.ts` (ventilation comptée une fois, sous-catégorie non recomptée dans la ligne parente, même transfert non compté deux fois en épargne)                                                                     |
| **Transferts neutres**                    | `finance.test.ts` : soldes déplacés au centime, exclus des statistiques, une seule entrée par transfert dans la liste, suppression des deux jambes ; e2e « transfert : déplace les soldes sans changer dépenses ni revenus »                                                                      |
| **Ajustements neutres**                   | `finance.test.ts` + e2e tableau de bord « ajustement exclu des dépenses et revenus »                                                                                                                                                                                                              |
| **Remboursements**                        | `finance.test.ts` : remboursement déduit de la dépense (pas un revenu), une transaction ne peut pas se rembourser elle-même                                                                                                                                                                       |
| **Ventilations (R2)**                     | Base : refus d'une transaction sans ventilation, de ventilations déséquilibrées, d'une dépense positive ; API : refus d'une catégorie de mauvais type ; e2e : « reste à ventiler » atteint 0                                                                                                      |
| **Modifier une dépense ventilée (R3)**    | 4 tests : rééquilibrage proportionnel au centime, catégorie conservée, ventilations fournies prioritaires, refus d'un montant trop faible ; la base refuse un montant modifié sans rééquilibrage                                                                                                  |
| **Budgets**                               | Domaine : restant, % consommé, alerte 80 %, dépassement, report positif et négatif, exemple de ton fichier Excel (reste à vivre 795,02 €, reste à affecter 35,02 €) ; API : consommé, épargne par livret, reprise du mois précédent avec report, dépense du 31/01 en janvier ; e2e budget complet |
| **Projets**                               | Dépensé, avancement, option hors budget mensuel (compte dans le projet et les stats, pas dans l'enveloppe) ; e2e projet                                                                                                                                                                           |
| **Recalcul automatique**                  | Modifier, supprimer puis restaurer une dépense recalcule soldes et budgets ; e2e suppression puis « Annuler »                                                                                                                                                                                     |
| **Isolation entre utilisateurs**          | Accès refusé sans session ; impossible de lire ou d'utiliser le compte, la catégorie, le projet ou la banque d'un autre ; 404 sur la transaction d'un autre                                                                                                                                       |
| **Concurrence**                           | 20 écritures simultanées sur un compte donnent un solde exact ; modification concurrente : une seule de deux modifications simultanées passe (réponse CONFLICT)                                                                                                                                   |
| **Limitation de débit**                   | Quota par utilisateur, mutations plus strictes que les lectures, chaque appel d'un lot compte, limitation par adresse sans session, message en français ; désactivée en test et en développement                                                                                                  |

### Application mobile

- **Logique** (103 tests) : pavé numérique (2 décimales, 9 chiffres, effacement), conversion saisie ↔ centimes, choix des 6 catégories récentes, arborescence des catégories, dates locales (passage de minuit, années bissextiles), formats français.
- **Parcours e2e** (5) : ajout rapide en 3 gestes visible dans les soldes et sur le Web ; annulation depuis la confirmation ; bouton « Enregistrer » désactivé sans montant ; modification puis suppression avec annulation ; reste à dépenser du mois.

### Parcours Web (11)

Inscription et création de comptes ; dépense et revenu ; dépense ventilée ; suppression et annulation ; duplication ; recherche ; transfert ; budget du mois avec dépassement et reprise ; projet ; indicateurs du tableau de bord ; ajustement de solde.

## 3. Ce qui n'est pas couvert

| Zone                                                 | Pourquoi                                                                                                                                                                                     | Risque                                                                                       |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Biométrie, écran de confidentialité, retour haptique | Impossibles à simuler sur l'aperçu web ; aucun test sur un vrai téléphone                                                                                                                    | Moyen : verrou qui ne se déclenche pas ou montants visibles dans le sélecteur d'applications |
| Composants Web isolés                                | Aucun test de composant ; seuls les parcours e2e les exercent                                                                                                                                | Faible à moyen : cas limites d'affichage non vérifiés                                        |
| Écrans mobiles natifs (iOS, Android)                 | Tests mobiles sur l'aperçu web uniquement ; Maestro prévu mais pas en place                                                                                                                  | Moyen : différences de rendu ou de clavier                                                   |
| Charge et performance                                | Aucun test de charge ; seule la concurrence à 20 écritures est testée                                                                                                                        | Faible pour un usage personnel                                                               |
| Conflit de modification côté écrans                  | L'API sait refuser une modification périmée, mais le Web et le mobile n'envoient pas la version de la transaction (constaté dans le code) : en pratique, le dernier enregistrement l'emporte | Faible à moyen : écrasement silencieux entre deux appareils                                  |
| Session et déconnexion des autres appareils          | Pas de parcours e2e dédié à la page Sécurité                                                                                                                                                 | Moyen                                                                                        |

## 4. Recommandations

1. **Vérification manuelle sur un vrai téléphone** (iOS et Android) avant toute mise en service : verrou à l'ouverture et après 5 minutes, repli sur le code, écran de confidentialité, vibration, grandes tailles de texte.
2. **Brancher la détection de conflit** dans les formulaires de modification Web et mobile (envoyer la version lue, afficher le message « modifiée ailleurs »), avec un parcours e2e.
3. **Ajouter un parcours e2e Sécurité** : liste des sessions, déconnexion d'un appareil, déconnexion des autres.
4. **Mettre en place Maestro** pour les parcours mobiles natifs (décision et validation de dépendance nécessaires).
5. **Tests de composants Web** sur les formulaires sensibles (ventilation, ajustement, transfert), si l'outil est validé.
6. **Test de charge léger** avant un éventuel hébergement partagé.

Les recommandations 4 et 5 demandent une décision du propriétaire (nouvelles dépendances, validation architecte et sécurité).
