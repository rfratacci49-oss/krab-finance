# Revue de la phase 3 — MVP Web (17/12/2026)

## Revues croisées

| Sujet                                              | Auteur             | Valideurs                  | Résultat                                                       |
| -------------------------------------------------- | ------------------ | -------------------------- | -------------------------------------------------------------- |
| Calculs financiers (soldes, budgets, ventilations) | backend-developer  | qa-engineer, code-reviewer | 18 scénarios sur base réelle, tous verts                       |
| Migration 0002 (unicité partielle des périodes)    | backend-developer  | code-reviewer              | Générée par drizzle-kit, relue                                 |
| Écrans Web                                         | frontend-developer | ux-designer                | Contrastes, cibles tactiles 44 px, toasts accessibles corrigés |
| Parcours complets                                  | qa-engineer        | —                          | 11 tests e2e verts                                             |

## Problèmes trouvés et corrigés

- **Bloquant** : deux saisies simultanées sur le même compte pouvaient fausser le solde. Les comptes sont maintenant verrouillés pendant chaque écriture (test : 20 écritures parallèles).
- L'épargne pouvait être comptée deux fois quand plusieurs lignes d'épargne existaient ; chaque livret a désormais sa ligne.
- Une sous-catégorie avec sa propre ligne de budget était aussi comptée dans la ligne de sa catégorie parente.
- La nature d'une catégorie (dépense ou revenu) pouvait changer alors qu'elle était utilisée ; une catégorie pouvait devenir son propre parent.
- Modifier une transaction d'un compte archivé était refusé.
- Le graphique d'évolution faisait une requête par mois ; il en fait 4 au total.
- Le formulaire de transaction perdait la catégorie de projet et la note à la modification.

## Points ouverts

- Rééquilibrage proportionnel des ventilations quand le montant change (règle R3) : à faire.
- Pas de tests de composants Web (couverture par les e2e seulement).
- Limitation du nombre de requêtes et autres points de sécurité reportés de la phase 2 : à traiter en phase 5.
- La liste des transactions sans filtre de compte n'affiche qu'une jambe de chaque transfert.
