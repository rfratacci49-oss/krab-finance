/** Message d'erreur compréhensible en français à partir d'une erreur d'API (même logique que le Web). */
export function errorMessage(error: unknown, fallback = "Une erreur est survenue. Réessaie.") {
  if (error instanceof Error) {
    const code = (error as Error & { data?: { code?: string } | null }).data?.code;
    if (code === "UNAUTHORIZED") return "Ta session a expiré. Reconnecte-toi.";
    if (code === "FORBIDDEN") return "Tu n'as pas accès à cette ressource.";
    if (code === "TOO_MANY_REQUESTS") return "Trop de requêtes. Patiente quelques secondes.";
    if (code === "INTERNAL_SERVER_ERROR") return fallback;
    const msg = error.message;
    // Erreurs de validation Zod sérialisées en JSON : on n'affiche pas le détail technique.
    if (msg.startsWith("[") || msg.startsWith("{")) {
      try {
        const issues = JSON.parse(msg) as { message?: string }[];
        if (Array.isArray(issues) && issues[0]?.message) return issues[0].message;
      } catch {
        /* ignore */
      }
      return "Certaines informations sont invalides.";
    }
    if (/fetch|network/i.test(msg))
      return "Impossible de joindre le serveur. Vérifie ta connexion.";
    return msg || fallback;
  }
  return fallback;
}

/** Session absente ou expirée côté API (code tRPC « UNAUTHORIZED »). */
export function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as Error & { data?: { code?: string } | null }).data?.code === "UNAUTHORIZED"
  );
}

/** Modification refusée car la ressource a changé depuis sa lecture (code tRPC « CONFLICT »). */
export function isConflict(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error as Error & { data?: { code?: string } | null }).data?.code === "CONFLICT"
  );
}
