# Guide utilisateur — Krab Finance

Ce guide t'explique comment utiliser Krab Finance au quotidien. Il décrit ce qui existe aujourd'hui (fin de phase 5).

- **Le Web** est ton poste de pilotage : comptes, transactions, budgets, projets, tableau de bord.
- **Le mobile** est ton compagnon du quotidien : ajouter une dépense en quelques secondes, voir tes soldes et ce qu'il te reste.
- Les deux partagent **les mêmes données** : ce que tu saisis d'un côté apparaît de l'autre.

## 1. Premiers pas

### Créer ton compte

1. Sur le Web, ouvre la page **Créer un compte**.
2. Saisis ton prénom, ton email et un mot de passe d'**au moins 12 caractères**.
3. Tu arrives sur le tableau de bord. Les catégories de base sont déjà créées pour toi (Salaire, Aides, Logement, Transport, Abonnements, Courses, Sorties & restaurants, Loisirs, Shopping, Santé, Cadeaux, Vacances, Divers, Épargne…).

> Le compte se crée sur le Web. L'application mobile sert ensuite à se connecter avec le même email et le même mot de passe.

### Ajouter tes comptes et livrets

Menu **Comptes** → **Nouveau compte**.

| Champ                | Ce qu'il faut mettre                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------- |
| Nom du compte        | Ex. « Compte courant », « Livret A »                                                                       |
| Type                 | Compte courant, Livret réglementé, Compte d'épargne, Carte à débit différé, Espèces, Investissement, Prêt… |
| Solde initial        | Le solde affiché par ta banque le jour de l'ouverture dans l'application (peut être 0)                     |
| Date d'ouverture     | Le jour à partir duquel tu suis ce compte (aujourd'hui par défaut)                                         |
| Couleur, commentaire | Facultatifs                                                                                                |

Crée ton **compte courant** en premier, puis tes **livrets**. Choisis bien le type « Livret réglementé », « Compte d'épargne » ou « Investissement » pour tes livrets : c'est ce qui permet de compter ton épargne automatiquement.

### Les soldes initiaux

Le solde initial est le point de départ. Ensuite, le solde évolue tout seul avec tes saisies. Si un jour il ne correspond plus à ta banque, utilise **Ajuster le solde** (voir section 5).

## 2. Saisir une dépense, un revenu, un remboursement

Menu **Transactions** → **Nouvelle transaction**. Choisis le type en haut du formulaire.

- **Montant** : toujours positif (ex. `12,50`). C'est le type qui décide si l'argent sort ou entre.
- **Date**, **Libellé** (ex. « Courses Carrefour »), **Compte**, **Catégorie** ; **Projet** et **Commentaire** sont facultatifs.

| Type              | Quand l'utiliser                                                 | Effet                                                                                |
| ----------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Dépense**       | Tu paies quelque chose                                           | Le solde baisse, l'enveloppe de la catégorie est consommée                           |
| **Revenu**        | Salaire, APL, prime…                                             | Le solde monte, compté dans les revenus du mois                                      |
| **Remboursement** | Sécurité sociale, retour d'article, ami qui te rembourse sa part | Le solde monte, mais **la dépense de la catégorie diminue** : ce n'est pas un revenu |

Pour un remboursement, tu peux indiquer la **dépense d'origine** (facultatif). Choisis la même catégorie que la dépense : 30 € de pharmacie remboursés 20 € comptent pour 10 € dans « Santé ».

Dans la liste, chaque ligne permet de **modifier**, **dupliquer** (copie à la date du jour, « En attente ») ou **supprimer**. Après une suppression, un bouton **Annuler** apparaît quelques secondes pour tout restaurer. La recherche et les **Filtres** (compte, catégorie, projet, type) t'aident à retrouver une opération.

## 3. Ventiler une dépense

Un ticket de supermarché peut mélanger courses et cadeau. Dans le formulaire, clique sur **Ventiler** :

1. Ajoute une ligne par part : montant + catégorie (+ projet si besoin).
2. Le compteur **« Reste à ventiler »** doit arriver à **0** (« Ventilation complète »).
3. Enregistre.

Chaque part compte dans le budget de sa catégorie, mais la dépense n'est comptée **qu'une seule fois** dans tes dépenses du mois.

Si tu modifies plus tard le montant total, rééquilibre les parts pour que leur somme corresponde au nouveau montant. Une dépense ventilée se modifie sur le Web (le mobile l'affiche en lecture seule).

## 4. Transfert entre comptes

Exemple : tu mets 100 € de ton compte courant sur ton Livret A.

**Comptes** → **Transférer** (ou **Transactions** → **Transfert**) → Depuis / Vers / Montant / Date.

Pourquoi ce n'est **ni une dépense ni un revenu** : l'argent ne quitte pas ta poche, il change seulement de compte. Ton patrimoine total ne bouge pas. Si on le comptait comme une dépense, tes dépenses du mois seraient gonflées à tort.

Ce que tu vois :

- le compte courant baisse, le livret monte, du même montant ;
- les dépenses et revenus du mois ne changent pas ;
- si le compte d'arrivée est un livret ou un compte d'épargne, **l'épargne du mois** augmente.

Supprimer un transfert supprime ses deux mouvements à la fois.

## 5. Ajuster un solde

Ton solde dans Krab Finance ne correspond pas à celui de ta banque (oubli, frais, arrondi) ?

**Comptes** → icône **Ajuster le solde** du compte → saisis le **solde réel** affiché par ta banque (il peut être négatif) → confirme.

L'application crée une ligne « Ajustement » égale à l'écart. Elle est visible dans l'historique, mais **n'est comptée ni en dépense ni en revenu** : elle ne fausse pas tes statistiques.

## 6. Le budget du mois

Menu **Budgets**. Tu choisis le mois avec les flèches.

### Créer le budget

- **Reprendre le mois précédent** : copie les lignes (noms, montants, catégories), jamais les dépenses.
- ou **Créer un budget vide**.

### Les lignes

Chaque ligne suit une catégorie (et ses sous-catégories). Son groupe vient de la catégorie :

| Groupe                              | Exemples                            | Colonne « consommé » |
| ----------------------------------- | ----------------------------------- | -------------------- |
| **Revenus**                         | Salaire, Aides                      | Reçu                 |
| **Charges fixes**                   | Logement, Transport, Abonnements    | Payé                 |
| **Dépenses variables** (tes postes) | Courses, Sorties, Cadeaux, Vacances | Dépensé              |
| **Épargne**                         | Épargne                             | Épargné              |

La ligne **Épargne** se remplit toute seule avec tes **transferts vers tes livrets** : pas besoin de la saisir à la main.

Les postes changent de couleur : orange à **80 %**, rouge « **Dépassé** » au-delà de 100 %.

### Le récapitulatif en haut de page

- **Revenus prévus** : la somme de tes lignes de revenus, ou un montant que tu saisis toi-même.
- **Charges fixes** : total prévu des charges fixes.
- **Reste à vivre** = revenus prévus − charges fixes.
- **Reste à affecter** : ce qui n'a pas encore de rôle. L'objectif est **0 €** (chaque euro a une mission).
- **Reste à dépenser** : ce qu'il reste dans tes postes de dépenses variables.
- **Hors budget** : dépenses dans des catégories qui n'ont pas de ligne ce mois-ci.

### Le report du reliquat

Dans une ligne, l'option **Report du reliquat sur le mois suivant** permet de ne pas repartir de zéro :

- **Pas de report** (par défaut) ;
- **Reporter le reliquat positif** : les 40 € non dépensés en Cadeaux s'ajoutent au mois suivant ;
- **Reporter le reliquat (positif ou dépassement)** : un dépassement est aussi reporté, il réduit le mois suivant.

Une dépense compte dans le mois de **sa date** : une dépense du 31 janvier saisie le 2 février compte en janvier.

## 6 bis. Les opérations récurrentes

Ton loyer, ton salaire, tes abonnements ou ton virement mensuel vers le Livret A reviennent chaque mois : crée-les une fois dans **Récurrences** (Web).

- Choisis le type (dépense, revenu ou transfert), le montant, le compte, la catégorie et le rythme : « tous les mois le 5 », « le dernier jour du mois », « toutes les 2 semaines le lundi », « tous les ans »…
- Krab Finance prépare les échéances du mois en cours et du mois suivant. Elles sont **prévues** : elles ne changent ni ton solde réel ni ton budget tant que tu ne les as pas validées.
- Dans **Budgets** (Web) ou l'onglet **Budgets** (mobile), la section **Échéances du mois** te les présente : **Valider** (tu peux corriger le montant, par exemple une facture d'électricité un peu plus élevée) ou **Ignorer** (annulable).
- Coche **Valider automatiquement à la date** pour les montants fixes (loyer) : l'échéance est validée toute seule le jour venu.
- Le **solde prévu fin de mois** (tableau de bord, Comptes, mobile) ajoute à ton solde réel les échéances encore à venir.
- Si le compte ou la catégorie d'une récurrence est archivé, elle se met en pause et te l'indique.

## 6 ter. Les objectifs d'épargne

Menu **Objectifs** (Web) ou bloc **Objectifs** sur l'accueil mobile. Un objectif, c'est une somme à atteindre (« Vacances 2027 : 2 000 € ») avec, si tu veux, une date.

- **Lié à un compte** : la progression suit tout seul le solde de ton livret. Si plusieurs objectifs partagent le même livret, il est réparti dans l'ordre de priorité (flèches haut/bas).
- **Suivi à la main** : tu indiques toi-même le montant déjà mis de côté.

Pour chaque objectif, Krab Finance affiche ce qu'il te reste à mettre de côté chaque mois pour tenir la date, la date d'atteinte estimée au rythme de tes 3 derniers mois, et un statut : **en avance**, **en retard** ou **atteint**. Le bouton **Programmer un virement mensuel** crée la récurrence mensuelle correspondante (voir 6 bis). Un objectif atteint peut être archivé.

Les objectifs ne changent rien à tes soldes ni à tes budgets : ce sont seulement des repères.

## 6 quater. Exporter vers Excel

Page **Transactions** → bouton **Exporter**. Choisis la période (ce mois-ci, mois dernier, cette année, l'année dernière, ou des dates précises), un compte ou tous, puis le format :

- **Excel (.xlsx)** : trois onglets. **Opérations** liste une ligne par ventilation, donc une dépense répartie sur deux catégories occupe deux lignes, et la colonne Montant s'additionne sans compter deux fois. **Synthèse mensuelle** reprend revenus, dépenses, épargne et patrimoine par mois complet, comme le tableau de bord. **Comptes** donne le solde actuel de chaque compte.
- **CSV** : les opérations seules, au format français, qui s'ouvre directement dans Excel ou LibreOffice.

Un transfert entre tes comptes apparaît sur les deux comptes avec le type « Transfert » : ce n'est ni une dépense ni un revenu. Les échéances prévues pas encore validées ne sont pas exportées. Le fichier est créé au moment du téléchargement et n'est pas conservé par Krab Finance.

Pour récupérer **toutes** tes données (sauvegarde complète), utilise plutôt l'export JSON de l'écran Sécurité.

## 6 quinquies. Importer un relevé de ta banque

Dans l'espace client de ta banque, exporte le relevé au format **CSV**. Puis page **Transactions** → **Importer** :

1. Choisis le compte concerné et le fichier. Il est lu sur ton ordinateur : il n'est ni envoyé ni conservé.
2. Vérifie les colonnes détectées (date, libellé, montant ou débit / crédit). Tu peux les changer.
3. Vérifie les lignes. Krab Finance a déjà fait le tri :
   - **Échéance prévue** : la ligne correspond à une opération récurrente attendue (ton loyer) ; elle sera validée, pas ajoutée une seconde fois.
   - **Doublon probable** : tu as déjà saisi cette dépense à la main ; la ligne est décochée.
   - **Déjà importée** : elle vient d'un import précédent ; elle ne peut pas être réimportée.
   - Un virement vers ton livret est proposé en **Transfert** : vérifie-le, sinon il compterait comme une dépense.
4. Lis le récapitulatif (dépenses, revenus, transferts) puis **Importer**.

Tu peux réimporter un relevé qui chevauche le précédent sans risque : rien n'est compté deux fois. Les IBAN et numéros de carte présents dans les libellés sont masqués.

## 7. Les projets et les enveloppes

Le même onglet, **Projets et enveloppes**, range deux choses différentes :

|            | **Projet**                            | **Enveloppe**                                  |
| ---------- | ------------------------------------- | ---------------------------------------------- |
| C'est quoi | Une dépense pour **un moment précis** | Une **réserve** à utiliser **n'importe quand** |
| Exemples   | Déménagement, vacances d'été, travaux | Cadeaux, imprévus voiture, santé               |
| Dates      | Début, fin facultative                | Aucune                                         |
| Statut     | À venir, En cours, Terminé, Archivé   | Disponible ou Archivée                         |
| Montants   | Dépenses prévues (Canapé 80 €…)       | Montants réservés (Anniversaires 200 €…)       |

**Nouveau projet** ou **Nouvelle enveloppe** : nom, puis la liste de ce que tu prévois ; le total en est la somme. Sur la fiche, le champ **Type** permet de transformer un projet en enveloppe (sa date de fin disparaît) ou l'inverse.

Pour l'alimenter, choisis-le dans le champ **Projet ou enveloppe** quand tu saisis une dépense, ou utilise **Ajouter une dépense** depuis sa fiche. Tu vois le dépensé (ou utilisé), le restant et l'avancement.

Une dépense affectée à un projet ou une enveloppe compte **dedans et dans le poste de sa catégorie au budget du mois**, mais **une seule fois** dans tes dépenses globales.

### Alimenter une enveloppe depuis le budget du mois

Dans **Budgets** → **Ajouter une ligne**, choisis **Enveloppe · Cadeaux** dans « Catégorie suivie » et indique le **montant versé** (ex. 50 €). La ligne apparaît dans **Versements dans les enveloppes** :

- le montant compte dans ton budget du mois (il réduit le « Reste à affecter »), et il est **mis de côté d'emblée** ;
- la **réserve** de l'enveloppe grossit d'autant (versements des mois passés et du mois en cours ; un budget préparé pour un mois futur ne la remplit pas encore) ;
- quand tu paies **depuis l'enveloppe** (champ **Projet ou enveloppe** de la dépense), la dépense fait baisser la réserve de l'enveloppe mais **ne fait pas baisser le budget du mois** : le poste de sa catégorie n'est pas consommé, puisque l'argent a déjà été mis de côté. Elle compte bien sûr une fois dans tes dépenses globales et ton solde.

**Reprendre le mois précédent** reprend aussi les versements. Une enveloppe alimentée par le budget ne peut pas redevenir un projet ; si tu la supprimes, ses versements restent des lignes libres.

> Dans le budget du mois, les lignes s'appellent des **postes** (Courses, Sorties…) : le mot « enveloppe » est réservé aux réserves de cet onglet.

### L'option « hors budget mensuel »

Case **Compte dans le budget mensuel** : décoche-la pour un projet ou une enveloppe financé par ton épargne (ex. achat d'une voiture). Ses dépenses comptent alors dans le projet et dans tes statistiques, mais **ne consomment pas tes postes du mois**.

## 8. Tableau de bord et graphiques

La page d'accueil du Web te donne :

- **Patrimoine total** (tous comptes), **Revenus du mois**, **Dépenses du mois** (remboursements déduits), **Capacité d'épargne** (avec l'épargne transférée) ;
- **Budget du mois** : % des postes consommé et alertes de dépassement ;
- **Dépenses par catégorie** ;
- **Prévu et réel par poste** ;
- **Revenus, dépenses et épargne sur 12 mois** ;
- **Évolution du patrimoine** et **Soldes par compte**.

Transferts et ajustements n'y sont jamais comptés comme dépenses ou revenus.

## 9. L'application mobile

Connecte-toi avec ton email et ton mot de passe. Cinq onglets : **Soldes**, **Transactions**, **Ajouter**, **Budgets**, **Réglages**.

> Les comptes, transferts, ajustements, budgets et projets se créent sur le Web. Le mobile sert à saisir vite et à consulter.

### Ajout rapide en 3 gestes

1. Onglet **Ajouter**.
2. Tape le montant au pavé numérique (ex. `12,50`).
3. Touche une de tes **catégories récentes** (les 6 que tu utilises le plus) : c'est enregistré.

Une vibration confirme l'enregistrement et tu vois **ce qu'il reste dans l'enveloppe** de la catégorie. Par défaut : dépense, compte courant, date du jour. **Plus d'options** permet de choisir Revenu, un autre compte, une autre date (hier, avant-hier…) ou un libellé. La première fois, choisis la catégorie dans la grille complète puis **Enregistrer**.

### Annuler

Juste après l'enregistrement, le bouton **Annuler** reste affiché environ 10 secondes : la saisie est supprimée et le montant revient pour que tu corriges. Dans l'onglet **Transactions**, tu peux aussi ouvrir une opération pour la modifier (montant, libellé, date, catégorie) ou la supprimer, avec **Annuler** juste après.

### Verrouillage biométrique

**Réglages** → **Verrouiller avec la biométrie**. L'application demande Face ID ou ton empreinte à l'ouverture et quand tu reviens après **plus de 5 minutes**. Le code du téléphone reste possible en secours. Quand tu changes d'application, un écran masque tes montants dans l'aperçu des applications ouvertes (même sans verrouillage activé).

### Synchronisation

Les données se rafraîchissent quand tu reviens sur l'application et quand le réseau revient. Tire l'écran **Soldes** vers le bas pour actualiser. Sans réseau, un bandeau « Hors ligne » t'avertit que les chiffres affichés peuvent dater ; la saisie hors ligne n'existe pas encore.

## 10. Sécurité

- **Session** : tu restes connecté jusqu'à 30 jours. Tu peux te déconnecter à tout moment (icône en haut sur le Web, **Réglages** sur mobile).
- **Appareils connectés** : menu **Sécurité** sur le Web. Tu y vois tes sessions actives, tu peux déconnecter un appareil précis ou **Déconnecter les autres appareils** (téléphone perdu, ordinateur partagé). Par précaution, cette liste n'est visible que peu après une connexion : si on te le demande, reconnecte-toi.
- **Widget de bureau** : **Sécurité → Créer un jeton** donne à un widget l'accès à deux montants, ton reste à dépenser et ton budget prévu du mois. Le jeton n'est affiché qu'une fois et expire au bout de 180 jours. Si tu perds ton ordinateur, révoque-le : déconnecter tes appareils ne suffit pas.
- **Pas d'IBAN ni de numéro de carte** dans les noms, libellés ou commentaires. L'application ne t'en demande jamais.
- Après trop de tentatives de connexion en peu de temps, l'application te demande de patienter avant de réessayer.

## 11. Questions fréquentes

**Mon solde ne correspond pas à celui de ma banque.**
Vérifie d'abord les opérations oubliées ou en double. S'il reste un écart, utilise **Ajuster le solde** (section 5) : l'écart est enregistré sans fausser tes dépenses ni tes revenus.

**« Cette transaction a été modifiée ailleurs, recharge-la. »**
La transaction a changé depuis que tu l'as ouverte (par exemple sur ton autre appareil). Ferme-la, recharge la page ou la liste, puis refais ta modification.

**« Trop de requêtes. Patiente quelques secondes. »**
Une protection limite le nombre d'actions par minute. Attends quelques secondes et recommence ; rien n'est perdu.

**Mon épargne n'apparaît pas.**
Vérifie que le compte d'arrivée est bien de type livret, compte d'épargne ou investissement, et que tu as fait un **transfert** (pas une dépense).

**J'ai supprimé une ligne de budget : mes dépenses ont disparu ?**
Non. Les transactions restent ; elles apparaissent dans « Hors budget ».

## 12. Ton fichier Excel, traduit dans Krab Finance

| Dans l'Excel, tu…                                                          | Dans Krab Finance, tu…                                                                            |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| créais un onglet par mois                                                  | choisis le mois dans **Budgets**, puis **Reprendre le mois précédent**                            |
| listais tes revenus (Salaire, APL, Prime d'activité, Mobili-Jeune)         | ajoutes des lignes de **Revenus** ; les revenus reçus se saisissent comme transactions « Revenu » |
| listais tes charges fixes (Loyer, Électricité, Internet…)                  | ajoutes des lignes de **Charges fixes** (Logement, Transport, Abonnements)                        |
| calculais le reste à vivre                                                 | le lis dans le récapitulatif : **Reste à vivre**                                                  |
| remplissais les colonnes Course, Sortie, Vacances, Cadeaux (10 lignes max) | saisis chaque dépense (illimitée, datée, sur un compte) ; l'enveloppe se met à jour seule         |
| calculais le « Reste » prévisionnel                                        | regardes **Reste à affecter** (objectif 0 €)                                                      |
| calculais le « Reste » réalisé                                             | regardes **Reste à dépenser** (Web et onglet Budgets du mobile)                                   |
| saisissais l'épargne réalisée à la main                                    | fais un **transfert** vers ton livret : l'épargne se compte toute seule                           |
| repartais de zéro chaque mois pour Vacances et Cadeaux                     | actives le **report du reliquat**, ou crées un **projet** « Vacances »                            |
| avais parfois deux montants pour une même enveloppe                        | n'as qu'**un seul montant prévu** par ligne                                                       |
| n'avais pas de vue d'ensemble                                              | consultes le **tableau de bord** et ses graphiques sur 12 mois                                    |

Pas encore disponibles (prévus plus tard) : opérations récurrentes automatiques, import bancaire, notifications, export, saisie hors ligne, gestion des catégories à l'écran.
