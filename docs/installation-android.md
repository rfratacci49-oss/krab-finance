# Installer Krab Finance sur un téléphone Android

Ce guide fabrique l'application Android (un fichier **APK**) et l'installe sur ton téléphone, gratuitement et sans passer par le Play Store. Tu n'as rien à installer sur ton ordinateur : la fabrication est lancée depuis GitHub et faite par les serveurs d'Expo.

Compte environ 15 minutes de manipulations, plus 10 à 30 minutes d'attente pendant la fabrication.

## Avant de commencer

- Le site doit être en ligne (guide [`deploiement.md`](deploiement.md)) et ton compte créé dessus : l'application utilise le même compte et les mêmes données.
- Dans les variables Vercel, `TRUSTED_ORIGINS` doit contenir `krabfinance://` (c'est le cas si tu as suivi le guide de mise en ligne). Sans cela, la connexion depuis l'application est refusée.

## Ce qui se passe

```mermaid
flowchart LR
    G[GitHub<br/>bouton « Run workflow »] -- envoie le code --> E[Expo EAS<br/>fabrique l'APK]
    E -- lien de téléchargement --> T[Ton téléphone<br/>installe l'APK]
    T -- HTTPS --> V[Ton site Vercel<br/>même compte, mêmes données]
```

L'offre gratuite d'Expo permet **15 fabrications Android par mois** ([tarifs Expo](https://expo.dev/pricing)), vérifié le 18/12/2026. Les fabrications gratuites passent après les comptes payants : l'attente varie de quelques minutes à plus d'une demi-heure.

## Étape 1 — Créer un compte Expo

1. Va sur [expo.dev/signup](https://expo.dev/signup) et crée un compte (gratuit).
2. Confirme ton adresse email si Expo le demande.

## Étape 2 — Donner à GitHub l'accès à Expo

1. Sur expo.dev, clique sur ton avatar → **Account settings** → **Access tokens**.
2. **Create token**, nomme-le `github-krab-finance`, puis copie la valeur affichée (elle ne sera plus visible ensuite).
3. Sur GitHub, ouvre le dépôt `krab-finance` → **Settings** → **Secrets and variables** → **Actions**.
4. Onglet **Secrets** → **New repository secret** :
   - **Name** : `EXPO_TOKEN`
   - **Secret** : la valeur copiée
5. **Add secret**.

> Ce jeton permet de lancer des fabrications sur ton compte Expo. Ne le colle nulle part ailleurs.

## Étape 3 — Indiquer l'adresse du site

Toujours dans **Settings → Secrets and variables → Actions**, onglet **Variables** → **New repository variable** :

- **Name** : `KRAB_API_URL`
- **Value** : l'adresse de ton site, par exemple `https://krab-finance.vercel.app` (sans `/` à la fin)

Cette adresse est intégrée dans l'application au moment de la fabrication. Si elle change un jour, il faudra refabriquer l'APK.

## Étape 4 — Lancer la fabrication

1. Sur GitHub, onglet **Actions** du dépôt → dans la liste à gauche, **APK Android**.
2. Bouton **Run workflow** → laisse la branche `main` et le champ vide → **Run workflow**.
3. Après une à deux minutes, la ligne passe au vert : le code est parti chez Expo.
   - La première fois, ce lancement crée aussi le projet `krab-finance` sur ton compte Expo et sa clé de signature Android (gardée par Expo).
4. Suis la fabrication sur [expo.dev](https://expo.dev) → projet **krab-finance** → **Builds**. Elle passe par « In queue », « In progress », puis « Finished ».

## Étape 5 — Installer l'APK sur le téléphone

1. Quand la fabrication est terminée, ouvre-la sur expo.dev : un bouton **Install** et un **QR code** s'affichent.
2. Scanne le QR code avec l'appareil photo du téléphone (ou ouvre expo.dev sur le téléphone, connecte-toi et touche **Install**).
3. Le téléphone télécharge `krab-finance….apk`. Ouvre le fichier depuis la notification ou l'application **Fichiers → Téléchargements**.
4. Android demande d'autoriser l'installation depuis le navigateur : **Paramètres** → active **Autoriser depuis cette source** → retour.
5. Touche **Installer**.
6. Si **Google Play Protect** affiche « Application inconnue » : **Plus de détails** → **Installer quand même**. C'est normal pour une application qui ne vient pas du Play Store.

Tu peux ensuite retirer l'autorisation de l'étape 4 (Paramètres → Applications → navigateur → Installer des applis inconnues).

## Étape 6 — Premier lancement

1. Ouvre **Krab Finance**.
2. Connecte-toi avec l'email et le mot de passe de ton compte du site.
3. Tu retrouves tes comptes, budgets et transactions. Tout ce que tu saisis sur le téléphone apparaît aussi sur le site, et inversement.

Si le serveur ne répond pas tout de suite au premier lancement, réessaie après quelques secondes : la base se réveille.

## Mettre à jour l'application

Quand de nouvelles fonctions sont fusionnées dans `main` :

1. Refais l'**étape 4** (Run workflow).
2. Installe le nouvel APK par-dessus l'ancien (**étape 5**) : comme il est signé avec la même clé, Android le remplace et tu restes connecté.

Les nouveautés côté serveur (calculs, données) sont disponibles immédiatement après la mise en ligne du site ; seul l'affichage de l'application demande un nouvel APK.

## Dépannage

| Symptôme                                                   | Cause probable et solution                                                                                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| La ligne GitHub est rouge : « Secret EXPO_TOKEN manquant » | Refais l'étape 2. Le nom doit être exactement `EXPO_TOKEN`, dans l'onglet **Secrets**.                                            |
| La ligne GitHub est rouge : « Adresse du site manquante »  | Refais l'étape 3. Le nom doit être exactement `KRAB_API_URL`, dans l'onglet **Variables**, et la valeur commencer par `https://`. |
| La fabrication échoue sur expo.dev                         | Ouvre la fabrication, section **Logs**, et envoie-moi la première erreur rouge.                                                   |
| « Quota » ou « limit » sur expo.dev                        | Les 15 fabrications gratuites du mois sont utilisées. Attends le mois suivant.                                                    |
| « Application non installée »                              | Une ancienne version signée autrement est présente : désinstalle-la, puis réinstalle.                                             |
| Connexion refusée dans l'application                       | Vérifie que `TRUSTED_ORIGINS` sur Vercel contient `krabfinance://`, puis **Redeploy** sur Vercel.                                 |
| L'application ne trouve pas le serveur                     | `KRAB_API_URL` ne correspond pas à l'adresse du site : corrige-la, puis refabrique (étape 4).                                     |
