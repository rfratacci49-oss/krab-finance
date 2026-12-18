/** Code tRPC logique d'une erreur d'API (`CONFLICT`, `NOT_FOUND`…), ou `undefined`. */
export function errorCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  return (error as Error & { data?: { code?: string } | null }).data?.code ?? undefined;
}

/** Message d'erreur compréhensible en français à partir d'une erreur d'API. */
export function errorMessage(error: unknown, fallback = "Une erreur est survenue. Réessaie.") {
  // Erreur tRPC (TRPCClientError) : `data.code` porte le code HTTP logique.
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

/** Transforme les erreurs Zod (safeParse) en { champ: message }. */
export function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const out: Record<string, string> = {};
  for (const i of issues) {
    const key = i.path.map(String).join(".");
    if (!(key in out)) out[key] = i.message;
  }
  return out;
}
