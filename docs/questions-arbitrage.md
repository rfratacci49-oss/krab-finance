# Questions et décisions à arbitrer

Les questions marquées ⭐ bloquent le démarrage de la phase 2. Pour chacune, une recommandation est proposée ; sans réponse, c'est elle qui sera appliquée.

## A. Décisions structurantes (techniques)

| #     | Question                                                                                                                                                                           | Recommandation                                      |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| ✅ A1 | Valides-tu la stack : monorepo TypeScript, Next.js (web), Expo (mobile), API Hono + tRPC, PostgreSQL + Drizzle, Better Auth ?                                                      | **Décidé le 17/12/2026 : stack validée**            |
| ✅ A2 | Hébergement : cloud géré (Vercel + Neon/Railway, région UE, ~0-15 €/mois) ou auto-hébergé (Docker sur un serveur / NAS à toi) ?                                                    | **Décidé le 17/12/2026 : cloud géré, région UE**    |
| A3    | Application mobile : usage perso via **Expo Go / build interne** d'abord, ou publication sur l'App Store / Play Store (comptes développeur payants : 99 $/an Apple, 25 $ Google) ? | Build interne d'abord ; iPhone ou Android ?         |
| A4    | Un seul utilisateur (toi) au départ, ou partage avec un·e conjoint·e / foyer dès le MVP ?                                                                                          | Un seul utilisateur, modèle prêt pour le multi      |
| A5    | Développement sur ta machine Windows (`J:\Krab Industries\Krab Finance`) ou uniquement via les sessions cloud + GitHub ?                                                           | Les deux possibles ; Docker Desktop requis en local |

## B. Questions fonctionnelles

| #     | Question                                                                                                                                      | Recommandation                                                                                   |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| ✅ B1 | Ton mois budgétaire commence-t-il le 1er ou au jour de versement du salaire ?                                                                 | **Décidé : le 1er du mois** (reste paramétrable plus tard)                                       |
| ⭐ B2 | Garde-t-on la logique du fichier : **Revenus → Charges fixes → Reste à vivre → Enveloppes → Reste** ?                                         | Oui, avec en plus « Reste à affecter » (objectif 0 €)                                            |
| B3    | Le reliquat d'une enveloppe (ex. Courses non dépensées) doit-il être reporté au mois suivant ? Pour toutes les enveloppes ou au cas par cas ? | Au cas par cas (option par ligne), désactivé par défaut                                          |
| B4    | Vacances / Cadeaux : enveloppes mensuelles (comme dans l'Excel) ou budgets projets alimentés chaque mois ?                                    | Vacances → projet avec épargne dédiée ; Cadeaux → enveloppe avec report                          |
| ✅ B5 | Tes cartes bancaires sont-elles à **débit immédiat** ou **différé** ?                                                                         | **Décidé : débit immédiat** → les cartes sont des moyens de paiement rattachés au compte courant |
| B6    | L'épargne : la considères-tu comme un « budget » à atteindre chaque mois (100 € prévu, 220 € réalisé dans l'Excel) ?                          | Oui : ligne Épargne suivie via les transferts vers les livrets                                   |
| B7    | Les charges fixes doivent-elles être pointées chaque mois (prévu vs réellement payé) ?                                                        | Oui, via les récurrences planifiées                                                              |
| B8    | Les aides (APL, prime d'activité, Mobili-Jeune) varient-elles ? Faut-il distinguer revenu prévu et reçu ?                                     | Oui                                                                                              |
| B9    | Une dépense de projet (ex. vacances) doit-elle aussi consommer le budget mensuel par défaut ?                                                 | Paramètre par projet (R19), « oui » par défaut                                                   |
| B10   | Devise unique EUR, ou besoin de devises étrangères (voyages) ?                                                                                | EUR seul au MVP, modèle prêt pour le multi-devises                                               |
| B11   | Notifications souhaitées en priorité : dépassement de budget, rappel de saisie quotidienne, échéance à venir, solde bas ?                     | Dépassement + rappel de saisie                                                                   |
| B12   | Historique : veux-tu importer tes données passées (autres mois Excel, relevés CSV de ta banque) ? Quelle(s) banque(s) ?                       | Import CSV en phase 6, banque à préciser                                                         |
| B13   | Nom et identité visuelle : « Krab Finance » ; as-tu un logo / une couleur fétiche ?                                                           | Proposition de palette en phase 2                                                                |

## C. Remarque sur le fichier Excel

Le fichier `Maîtrise Budget.xlsx` a bien été trouvé dans les fichiers du projet et analysé (`docs/analyse-excel.md`). Seul l'onglet _Janvier_ est rempli : si tu as d'autres mois remplis ou un fichier plus complet, il affinera les catégories et les habitudes de suivi.
