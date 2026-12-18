/**
 * Paramètre ajouté à /connexion quand le cookie de session existe mais n'est plus valide
 * (session expirée ou révoquée) : le proxy laisse alors afficher la connexion au lieu de
 * renvoyer vers l'accueil, ce qui évite une boucle de redirections.
 */
export const EXPIRED_QUERY = { key: "session", value: "expiree" } as const;

export const EXPIRED_LOGIN_URL = `/connexion?${EXPIRED_QUERY.key}=${EXPIRED_QUERY.value}`;

/** Paramètre ajouté à /connexion après la suppression du compte (message de confirmation). */
export const ACCOUNT_DELETED_QUERY = { key: "compte", value: "supprime" } as const;

export const ACCOUNT_DELETED_LOGIN_URL = `/connexion?${ACCOUNT_DELETED_QUERY.key}=${ACCOUNT_DELETED_QUERY.value}`;
