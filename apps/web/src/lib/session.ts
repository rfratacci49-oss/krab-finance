/**
 * Paramètre ajouté à /connexion quand le cookie de session existe mais n'est plus valide
 * (session expirée ou révoquée) : le proxy laisse alors afficher la connexion au lieu de
 * renvoyer vers l'accueil, ce qui évite une boucle de redirections.
 */
export const EXPIRED_QUERY = { key: "session", value: "expiree" } as const;

export const EXPIRED_LOGIN_URL = `/connexion?${EXPIRED_QUERY.key}=${EXPIRED_QUERY.value}`;
