/**
 * Limitation de débit des procédures tRPC (en plus de celle de Better Auth sur /api/auth).
 *
 * Algorithme : fenêtre glissante approchée (« sliding window counter ») — on garde le compteur de la
 * fenêtre fixe courante et celui de la précédente, pondéré par la part de la fenêtre précédente encore
 * couverte. Mémoire O(1) par clé, pas de rafale permise à la frontière de deux fenêtres.
 *
 * Clé : `user:<id>` si la requête est authentifiée, sinon `ip:<adresse>`. Les mutations et les lectures
 * ont des compteurs séparés, les mutations étant plus strictes. Chaque appel d'un lot tRPC compte.
 *
 * Stockage en mémoire du processus : valable pour UNE instance de l'API. Avec plusieurs instances,
 * chaque instance applique sa propre limite (la limite effective est multipliée par le nombre
 * d'instances) et les compteurs repartent de zéro à chaque redémarrage. Pour du multi-instances,
 * implémenter `RateLimiter` sur un stockage partagé (Redis ou table PostgreSQL).
 */

export type RateLimitKind = "query" | "mutation";

export interface RateLimitRule {
  /** Durée de la fenêtre, en millisecondes. */
  windowMs: number;
  /** Nombre maximal d'appels dans une fenêtre glissante. */
  max: number;
}

export interface RateLimitConfig {
  enabled: boolean;
  query: RateLimitRule;
  mutation: RateLimitRule;
}

export const DEFAULT_RATE_LIMITS: Omit<RateLimitConfig, "enabled"> = {
  query: { windowMs: 60_000, max: 300 },
  mutation: { windowMs: 60_000, max: 60 },
};

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterMs: number };

export interface RateLimiter {
  readonly enabled: boolean;
  hit(key: string, kind: RateLimitKind): RateLimitResult;
}

interface Bucket {
  windowStart: number;
  current: number;
  previous: number;
}

/** Au-delà de ce nombre de clés, on purge celles dont la dernière fenêtre est échue. */
const SWEEP_THRESHOLD = 10_000;

export function createRateLimiter(
  config: RateLimitConfig,
  now: () => number = Date.now,
): RateLimiter {
  const buckets = new Map<string, Bucket>();

  function sweep(t: number) {
    for (const [key, b] of buckets) {
      const windowMs = config[key.startsWith("mutation|") ? "mutation" : "query"].windowMs;
      if (t - b.windowStart >= 2 * windowMs) buckets.delete(key);
    }
  }

  return {
    enabled: config.enabled,
    hit(key, kind) {
      if (!config.enabled) return { allowed: true };
      const { windowMs, max } = config[kind];
      const t = now();
      const id = `${kind}|${key}`;
      const windowStart = t - (t % windowMs);
      let b = buckets.get(id);
      if (!b) {
        if (buckets.size >= SWEEP_THRESHOLD) sweep(t);
        b = { windowStart, current: 0, previous: 0 };
        buckets.set(id, b);
      } else if (b.windowStart !== windowStart) {
        // Fenêtre suivante : l'ancienne courante devient la précédente (ou zéro si plus ancienne).
        b.previous = windowStart - b.windowStart === windowMs ? b.current : 0;
        b.current = 0;
        b.windowStart = windowStart;
      }
      const elapsed = t - windowStart;
      const weight = (windowMs - elapsed) / windowMs;
      const estimated = b.previous * weight + b.current;
      if (estimated + 1 > max) {
        // Temps avant que la part pondérée de la fenêtre précédente libère une place (ou fin de fenêtre).
        const retryAfterMs =
          b.previous > 0 && b.current < max
            ? Math.max(1, Math.ceil(windowMs * (1 - (max - 1 - b.current) / b.previous) - elapsed))
            : windowMs - elapsed;
        return { allowed: false, retryAfterMs: Math.min(retryAfterMs, windowMs - elapsed) };
      }
      b.current += 1;
      return { allowed: true };
    },
  };
}

/** Désactivée en développement et en test, comme la limitation de Better Auth. */
export function rateLimitConfigFor(
  nodeEnv: "development" | "test" | "production",
): RateLimitConfig {
  return { enabled: nodeEnv === "production", ...DEFAULT_RATE_LIMITS };
}

export const RATE_LIMIT_MESSAGE =
  "Trop de requêtes : patiente quelques instants avant de réessayer.";
