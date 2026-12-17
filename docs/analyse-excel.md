# Analyse du fichier « Maîtrise Budget.xlsx »

Fichier fourni par Le Krab comme référence fonctionnelle. Les montants sont repris ici uniquement pour illustrer la structure.

## 1. Structure observée

- **1 onglet par mois** : seul `Janvier` est rempli ; `Feuil2` à `Feuil12` sont vides (prévus pour les autres mois).
- L'onglet `Janvier` contient 4 blocs :

| Bloc                                  | Contenu                                                                                                          | Calcul                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **Revenus** (A1:B6)                   | Salaire 1 250 €, APL 200 €, Prime d'activité 100 €, Mobili-Jeune 90 €                                            | Total = 1 640 €                                |
| **Charges fixes** (A8:B15)            | Loyer 540 €, Électricité 100 €, Internet 36 €, Basic-Fit 25 €, Claude Code 21,98 €, SNCF 122 €                   | Total = 844,98 €                               |
| **Enveloppes de suivi** (D1:N12)      | 4 colonnes : Course (250 €), Sortie (200 €), Vacances (250 €), Cadeaux (250 €), avec 10 lignes de saisie chacune | Restant = plafond − somme des dépenses saisies |
| **Prévisionnel vs Réalisé** (A17:E29) | Reste à vivre, puis Course, Sortie, Vacances, Cadeaux, Épargne                                                   | Reste = Reste à vivre − somme des allocations  |

### Méthode de calcul (reconstituée)

```
Reste à vivre      = Σ revenus − Σ charges fixes            = 1 640 − 844,98 = 795,02 €
Prévisionnel       : allocations Course 260, Sortie 200, Vacances 100, Cadeaux 100, Épargne 100 = 760 €
Reste prévisionnel = 795,02 − 760                            = 35,02 €
Réalisé            : dépenses saisies par enveloppe + épargne réelle (220 €, saisie à la main)
Reste réalisé      = Reste à vivre − Σ réalisé
```

## 2. Ce que cela dit de la façon de gérer le budget

1. **Méthode « reste à vivre » + enveloppes** : on retire d'abord les charges fixes, puis on répartit le reste dans des enveloppes. C'est très proche du _zero-based budgeting_ de YNAB (« donner un rôle à chaque euro ») : l'application doit afficher un **« Reste à affecter »**.
2. **Deux natures de dépenses** : les **charges fixes** (connues, récurrentes, peu suivies au jour le jour) et les **dépenses variables** suivies dans des enveloppes.
3. **Revenus multiples et en partie variables** (aides : APL, prime d'activité, Mobili-Jeune) : prévoir un revenu _prévu_ et un revenu _reçu_.
4. **L'épargne est traitée comme une enveloppe**, avec un réalisé différent du prévu (220 € vs 100 €).
5. **Vacances et Cadeaux** sont des enveloppes mensuelles qui servent en réalité à **mettre de côté** pour une dépense future (provision).
6. Suivi **mensuel**, saisie manuelle, granularité : catégorie seulement (pas de sous-catégorie, pas de compte, pas de date par dépense).

## 3. Limites du fichier (et ce que l'application améliore)

| Limite constatée                                                                                                                           | Amélioration proposée                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Deux montants différents pour une même enveloppe (Course : 250 € en en-tête, 260 € au prévisionnel ; Vacances et Cadeaux : 250 € vs 100 €) | Un seul montant prévu par ligne de budget, source unique de vérité                                        |
| 10 lignes de saisie maximum par enveloppe, sans date ni libellé obligatoire                                                                | Transactions illimitées, datées, avec libellé, compte et moyen de paiement                                |
| Épargne réalisée saisie à la main                                                                                                          | L'épargne = **transfert** vers un livret ; calculée automatiquement, et **non comptée comme une dépense** |
| Charges fixes ressaisies chaque mois                                                                                                       | **Transactions récurrentes** générées automatiquement, budget du mois dupliqué en un clic                 |
| Pas de lien avec les comptes ni les soldes                                                                                                 | Chaque transaction est rattachée à un compte ; soldes et patrimoine calculés                              |
| Le « réalisé » des charges fixes n'est pas suivi (on suppose qu'elles sont payées)                                                         | Pointage : prévu / payé, avec écart (ex. électricité régularisée)                                         |
| Les provisions (Vacances, Cadeaux) repartent de zéro chaque mois                                                                           | Option **report du reliquat** d'un mois sur l'autre, ou budget projet « Vacances » alimenté chaque mois   |
| Aucune vision annuelle ni graphique                                                                                                        | Dashboard, comparaisons mensuelles, évolution de l'épargne                                                |
| 12 onglets à maintenir                                                                                                                     | Une seule base, navigation par mois                                                                       |

## 4. Traduction dans le modèle de l'application

| Notion Excel                 | Notion Krab Finance                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| Onglet mensuel               | **Plan mensuel** (`budget_period`, mois AAAA-MM)                                              |
| Revenus                      | Lignes de budget de type _revenu_ (prévu) + transactions de revenu (réel)                     |
| Charges fixes                | Lignes de budget du groupe « Charges fixes », alimentées par des **transactions récurrentes** |
| Enveloppes (Course, Sortie…) | Lignes de budget du groupe « Dépenses variables », reliées à une **catégorie**                |
| Épargne                      | Ligne de budget « Épargne » suivie via les **transferts vers les comptes d'épargne**          |
| Reste à vivre                | Indicateur calculé : revenus − charges fixes                                                  |
| Reste (prévisionnel)         | Indicateur **« Reste à affecter »**                                                           |
| Reste (réalisé)              | Indicateur **« Reste à dépenser »** du mois                                                   |
| Vacances (provision)         | Ligne de budget avec report, ou **budget projet** alimenté mensuellement                      |

### Catégories initiales proposées (inspirées du fichier + de la demande)

- **Revenus** : Salaire, Aides (APL, Prime d'activité, Mobili-Jeune), Remboursements, Autres revenus
- **Logement** : Loyer, Électricité, Internet
- **Transport** : Abonnement SNCF, Carburant, Autres transports
- **Abonnements** : Logiciels (Claude Code), Sport (Basic-Fit), Streaming
- **Courses**
- **Sorties & restaurants**
- **Loisirs**, **Shopping**, **Santé**, **Cadeaux**, **Vacances**, **Divers**
- **Épargne** (catégorie technique, alimentée par les transferts)

Ces catégories seront modifiables ; les sous-catégories sont optionnelles.
