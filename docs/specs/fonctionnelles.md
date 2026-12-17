# Spécifications fonctionnelles (v0 — phase 1)

## 1. Périmètre par application

| Fonction                                                                    | Web        | Mobile                                               |
| --------------------------------------------------------------------------- | ---------- | ---------------------------------------------------- |
| Comptes : créer, modifier, archiver, historique, ajuster le solde           | ✅ complet | consultation + ajustement                            |
| Transferts entre comptes                                                    | ✅         | ✅ (simplifié)                                       |
| Transactions : ajouter, modifier, supprimer, dupliquer, rechercher, filtrer | ✅ complet | **ajout rapide**, liste récente, modification simple |
| Ventilation multi-catégories / projet                                       | ✅         | lecture + affectation projet simple                  |
| Budgets mensuels : créer, dupliquer, reprendre le mois précédent            | ✅         | consultation (restant, %)                            |
| Budgets projets                                                             | ✅         | consultation + affectation                           |
| Dashboard & graphiques                                                      | ✅ complet | synthèse « reste à dépenser »                        |
| Récurrences                                                                 | ✅         | validation des échéances proposées                   |
| Notifications                                                               | réglages   | réception                                            |

## 2. Règles métier et cas particuliers

### Transactions

- **R1** Montant saisi toujours positif ; le type (dépense / revenu) donne le signe.
- **R2** Une transaction a au moins une ventilation ; Σ ventilations = montant. Une saisie simple crée une ventilation unique.
- **R3** Modifier le montant d'une transaction ventilée demande de rééquilibrer les ventilations (proposition automatique proportionnelle avec `allocate`).
- **R4** Supprimer une transaction : suppression logique, soldes et budgets recalculés, annulation possible (toast « Annuler » 10 s).
- **R5** Dupliquer : copie à la date du jour, statut `pending`.
- **R6** Transactions **planifiées** (`planned`) n'affectent pas le solde réel mais apparaissent dans le **solde prévisionnel**.

### Transferts

- **R7** Un transfert crée deux transactions liées (`transfer_id`), sorties du compte A et entrée sur le compte B, même date et même montant.
- **R8** Un transfert n'est **jamais** compté en revenu ni en dépense. Vers un compte d'épargne, il alimente l'indicateur « Épargne du mois ».
- **R9** Modifier ou supprimer une jambe modifie/supprime l'autre.

### Remboursements

- **R10** Un remboursement (ex. Sécurité sociale, retour article) est une entrée de type `refund`, liée si possible à la dépense d'origine, ventilée sur la même catégorie : il **réduit la dépense nette** de la catégorie et du budget, il n'est pas un revenu.
- **R11** Un remboursement d'un tiers pour une dépense partagée suit la même règle.

### Budgets mensuels

- **R12** Une ligne de budget suit une catégorie (et ses sous-catégories) sur le mois budgétaire.
- **R13** Le consommé est recalculé en temps réel après toute création / modification / suppression.
- **R14** Dépassement : restant < 0 → alerte visuelle (orange ≥ 80 %, rouge > 100 %) et notification optionnelle.
- **R15** « Reprendre le mois précédent » copie les lignes (noms, montants, catégories), pas les dépenses. Option de report du reliquat par ligne.
- **R16** Changement de période : une dépense datée du 31/01 compte dans janvier, même saisie le 02/02. Le début de mois budgétaire est paramétrable (ex. jour de paie).

### Budgets projets

- **R17** Statut automatique proposé : à venir (avant début), en cours, terminé (après la fin ou cible atteinte), archivé (manuel).
- **R18** Une ventilation peut avoir catégorie + projet : elle compte dans le budget mensuel de sa catégorie **et** dans le projet, mais une seule fois dans les dépenses globales.
- **R19** Option par projet : « exclure du budget mensuel » (ex. achat de voiture financé par l'épargne) — la dépense compte alors dans le projet et les statistiques globales, mais pas dans les enveloppes mensuelles.

### Comptes

- **R20** Ajustement manuel de solde = transaction `adjustment` (écart), exclue des statistiques, visible dans l'historique.
- **R21** Archiver un compte : interdit si solde ≠ 0 sans confirmation ; historique conservé ; exclu des listes de saisie.

## 3. Parcours utilisateurs principaux

### P1 — Ajouter une dépense sur mobile (objectif : < 5 s, 3 gestes)

1. Ouvrir l'app → bouton **+** central (ou raccourci écran d'accueil / widget).
2. Pavé numérique affiché immédiatement → saisir `12,50`.
3. Toucher une catégorie parmi les **6 plus probables** (récentes, heure, lieu plus tard) → enregistré.
   Compte par défaut, date du jour ; libellé, compte, projet modifiables via « Plus d'options ». Retour haptique + reste à dépenser de la catégorie affiché.

### P2 — Préparer le budget du mois sur le Web

1. Budgets → mois suivant → « Reprendre le mois précédent ».
2. Ajuster les montants ; le bandeau **Reste à affecter** se met à jour (objectif : 0 €).
3. Valider → les récurrences du mois (loyer, internet…) sont planifiées.

### P3 — Suivre le mois

Dashboard : revenus, dépenses, reste à dépenser, enveloppes par % consommé, alertes de dépassement, comparaison prévu / réel.

### P4 — Mettre de côté et suivre un projet (ex. Vacances)

Créer le projet (cible, dates, catégories), alimenter un livret dédié par transferts mensuels, affecter les dépenses au projet, suivre l'avancement.

### P5 — Faire un transfert vers l'épargne

Comptes → Transférer → de / vers / montant → l'épargne du mois augmente, les dépenses ne changent pas.

### P6 — Rapprocher un solde

Compte → « Ajuster le solde » → saisir le solde bancaire réel → l'écart crée un ajustement.

## 4. Glossaire

- **Ventilation** : part d'une transaction affectée à une catégorie / un projet.
- **Reste à affecter** : revenus prévus non encore répartis dans le budget.
- **Reste à dépenser** : ce qu'il reste dans les enveloppes de dépenses variables.
- **Reste à vivre** : revenus − charges fixes (notion du fichier Excel).
- **Transfert** : mouvement entre deux comptes de l'utilisateur, neutre pour les statistiques.
