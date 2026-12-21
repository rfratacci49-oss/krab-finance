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
| Objectifs d'épargne                                                         | ✅         | consultation (progression, effort mensuel)           |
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
- **R19** Option par projet : « exclure du budget mensuel » (ex. achat de voiture financé par l'épargne) — la dépense compte alors dans le projet et les statistiques globales, mais pas dans les postes du budget mensuel.
- **R19 bis** Projet ou enveloppe : un **projet** vise un moment précis (daté, statut à venir / en cours / terminé) ; une **enveloppe** est une réserve sans date de fin, utilisable n'importe quand (disponible ou archivée). Même calcul (prévu = Σ montants prévus, dépensé, restant), même onglet. « Enveloppe » ne désigne plus les lignes du budget mensuel, appelées **postes**.
- **R19 ter** Une ligne du budget mensuel peut **verser** un montant dans une enveloppe (sans catégorie) : il compte comme affecté et mis de côté dans le mois, et s'ajoute à la réserve de l'enveloppe. Une dépense payée depuis une enveloppe ne consomme aucun poste du budget mensuel (pas de double comptage avec le versement), mais compte une fois dans les statistiques.

### Comptes

- **R20** Ajustement manuel de solde = transaction `adjustment` (écart), exclue des statistiques, visible dans l'historique.
- **R21** Archiver un compte : interdit si solde ≠ 0 sans confirmation ; historique conservé ; exclu des listes de saisie.

### Objectifs d'épargne

- **G1** Un objectif a un nom, une cible (> 0), et facultativement une date cible, un compte lié, un projet financé, une couleur et une icône. Il n'est qu'une **vue** : il ne crée aucune écriture et ne change ni soldes, ni statistiques, ni budgets, ni patrimoine.
- **G2** Une seule source de progression : **compte lié** (part de son solde) **ou** montant « déjà mis de côté » saisi à la main, jamais les deux. Choisir un compte efface le montant saisi. Un montant saisi est déclaratif : si l'argent est sur un compte suivi, lier ce compte.
- **G3** Répartition sans double comptage : le solde réel positif d'un compte (hors opérations prévues, R6) est attribué à ses objectifs actifs **par ordre de priorité** ; chacun reçoit au plus sa cible, le reste passe au suivant ; le surplus reste « non affecté ». Un retrait réduit d'abord le moins prioritaire. Σ des parts ≤ solde.
- **G4** La priorité se change par glisser-déposer (réordonnancement) ; la répartition suit immédiatement.
- **G5** Effort mensuel = (cible − atteint) ÷ mois restants, arrondi au centime supérieur. Mois restants = mois entre le mois courant et celui de la date cible (au moins 1) : l'épargne du mois courant est supposée déjà sur le compte. Sans date cible : pas d'effort, statut « sans échéance ». Plusieurs objectifs d'un même compte : les efforts s'additionnent.
- **G6** Statut : **atteint** ; **en avance** si l'atteint est au moins au niveau d'une progression linéaire de la création à la date cible ; **en retard** sinon, si la date est passée, ou si la date d'atteinte estimée au rythme actuel dépasse la date cible ; **sans échéance**. Date d'atteinte estimée (mois) d'après l'épargne moyenne des 3 derniers mois complets vers le compte (transferts nets), en tenant compte des objectifs prioritaires ; aucune estimation si cette épargne est nulle ou négative. Progression prévue fin de mois : même répartition sur le solde prévisionnel (R6).
- **G7** Terminer un objectif le fige « atteint » et le retire du partage (son argent revient aux suivants) ; l'archiver le masque (part nulle). Les deux sont réversibles. Si le compte lié est archivé ou supprimé, la progression tombe à 0 avec un avertissement : choisir un autre compte. Suppression logique.
- **G8** « Programmer l'épargne » propose un virement mensuel (compte courant → compte de l'objectif, montant = effort mensuel, le 1er de chaque mois du mois suivant à la date cible), à valider comme toute récurrence ; rien n'est créé sans action de l'utilisateur.

### Export Excel / CSV

- **X1** Depuis Transactions → **Exporter** : une période (ce mois-ci, mois dernier, cette année, l'année dernière, ou personnalisée, 10 ans au plus), tous les comptes ou un seul, et un format : Excel (.xlsx) ou CSV.
- **X2** Une ligne par **ventilation** : la somme des lignes d'une opération vaut son montant, sans double comptage. Une opération sans ventilation (transfert, ajustement) donne une ligne.
- **X3** Un **transfert** apparaît sur ses deux comptes (sortie négative, entrée positive), de type « Transfert », avec le compte de contrepartie ; jamais comme dépense ou revenu.
- **X4** Exclues : les échéances **prévues** non validées et les opérations supprimées.
- **X5** Excel ajoute « Synthèse mensuelle » (mois **complets**, tous comptes, mêmes chiffres que le tableau de bord ; omise si l'export est limité à un compte) et « Comptes » (solde actuel ; limité au compte choisi le cas échéant).
- **X6** CSV au format français (point-virgule, virgule décimale, JJ/MM/AAAA), qui s'ouvre directement dans Excel. Un texte qui pourrait être lu comme une formule est préfixé d'une apostrophe. Le fichier n'est jamais conservé sur le serveur.

### Import de relevés CSV

- **I1** Transactions → **Importer** : un compte de destination et le fichier CSV exporté par la banque. Le fichier est lu sur l'appareil ; il n'est ni envoyé ni conservé, seules les opérations retenues sont enregistrées.
- **I2** Colonnes détectées automatiquement (séparateur, ligne d'en-tête, date, libellé, montant ou Débit / Crédit, format de date), modifiables. Le libellé complémentaire n'est jamais ajouté d'office. Les lignes illisibles et les lignes de solde sont listées et ignorées.
- **I3** Minimisation : IBAN, numéros de carte et références de mandat (RUM, ICS) sont masqués dans les libellés avant tout envoi, et de nouveau par l'API.
- **I4** Chaque ligne a une empreinte (compte, date, montant, libellé, rang parmi les lignes identiques du fichier). Une ligne déjà importée sur ce compte, même supprimée ensuite (jusqu'à sa purge), n'est jamais recréée : réimporter un relevé ou un relevé qui chevauche le précédent est sans effet.
- **I5** Rapprochement un pour un sur tout le relevé : une ligne qui correspond à une **échéance prévue** (même sens, ± 5 jours, montant à 10 % près, montant exact d'abord) **valide** cette échéance au lieu de créer une opération ; une ligne de même montant qu'une opération déjà enregistrée (± 3 jours, ± 5 pour une jambe de transfert) est un **doublon probable**, décoché par défaut.
- **I6** Type proposé d'après le signe ; **Transfert** proposé quand ce libellé a déjà servi pour un transfert de ce compte, ou quand il cite le nom d'un autre compte. Un transfert crée ses deux jambes : ni dépense ni revenu. Catégorie proposée : celle de la dernière opération au libellé semblable.
- **I7** L'import se fait par lots de 200 lignes, chacun tout ou rien et rejouable sans doublon. Une échéance validée entre l'aperçu et l'import est signalée et la ligne revient à la vérification.
- **I8** Avant l'import, un récapitulatif donne les totaux de dépenses, revenus et transferts.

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

Dashboard : revenus, dépenses, reste à dépenser, postes par % consommé, alertes de dépassement, comparaison prévu / réel.

### P4 — Mettre de côté et suivre un projet (ex. Vacances)

Créer le projet (cible, dates, catégories), alimenter un livret dédié par transferts mensuels, affecter les dépenses au projet, suivre l'avancement.
Avec un **objectif d'épargne** lié au livret et au projet : Objectifs → Nouveau → nom, cible, date, livret → l'écran affiche l'atteint (part du livret), l'effort mensuel, le statut et la date estimée → « Programmer l'épargne » pré-remplit un virement récurrent (G8). Le jour du départ, les dépenses sont affectées au projet ; l'objectif est marqué terminé (G7).

### P5 — Faire un transfert vers l'épargne

Comptes → Transférer → de / vers / montant → l'épargne du mois augmente, les dépenses ne changent pas.

### P6 — Rapprocher un solde

Compte → « Ajuster le solde » → saisir le solde bancaire réel → l'écart crée un ajustement.

## 4. Glossaire

- **Ventilation** : part d'une transaction affectée à une catégorie / un projet.
- **Reste à affecter** : revenus prévus non encore répartis dans le budget.
- **Reste à dépenser** : ce qu'il reste dans les postes de dépenses variables.
- **Reste à vivre** : revenus − charges fixes (notion du fichier Excel).
- **Transfert** : mouvement entre deux comptes de l'utilisateur, neutre pour les statistiques.
- **Objectif d'épargne** : cible à atteindre, financée par la part d'un compte (par priorité) ou par un montant saisi ; vue calculée, jamais une écriture.
