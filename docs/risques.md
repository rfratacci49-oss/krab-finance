# Registre des risques

| #   | Risque                                                        | Prob.   | Impact   | Mitigation                                                                                |
| --- | ------------------------------------------------------------- | ------- | -------- | ----------------------------------------------------------------------------------------- |
| R1  | Erreur de calcul (flottants, arrondis, double comptage)       | Moyenne | Critique | Centimes `bigint`, ventilations, tests par propriétés, revue QA obligatoire               |
| R2  | Incohérence solde ↔ transactions après modification           | Moyenne | Élevé    | Transactions SQL, solde recalculable, commande de vérification, audit_log                 |
| R3  | Fuite de données financières                                  | Faible  | Critique | Isolation par user, auth robuste, HTTPS, minimisation, audit sécurité, secrets hors dépôt |
| R4  | Périmètre trop large → MVP qui tarde                          | Élevée  | Élevé    | Phases strictes, MoSCoW, MVP web d'abord                                                  |
| R5  | Complexité Expo + monorepo (dépendances natives, hoisting)    | Moyenne | Moyen    | Modèle create-t3-turbo, CI de build mobile tôt                                            |
| R6  | Saisie mobile trop lente → abandon de l'outil                 | Moyenne | Élevé    | Parcours P1 testé (≤ 3 gestes), mesuré en E2E                                             |
| R7  | Synchronisation bancaire future coûteuse / réglementée (DSP2) | Élevée  | Moyen    | Passer par un agrégateur agréé, import CSV d'abord, champs `external_id` prévus           |
| R8  | Perte de données (hébergement)                                | Faible  | Critique | Sauvegardes quotidiennes chiffrées, export utilisateur, test de restauration              |
| R9  | Dépendances abandonnées / vulnérables                         | Moyenne | Moyen    | Dependabot, `pnpm audit` en CI, ADR pour chaque dépendance majeure                        |
| R10 | Conflits entre agents sur les mêmes fichiers                  | Moyenne | Moyen    | Propriété de fichiers par agent, missions séquentielles si recouvrement                   |
