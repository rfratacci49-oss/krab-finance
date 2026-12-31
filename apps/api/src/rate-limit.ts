/**
 * Limitation de débit des procédures tRPC (en plus de celle de Better Auth sur /api/auth).
 *
 * Algorithme : fenêtre glissante approchée (« sliding window counter ») — on garde le compteur de la
 * fenêtre fixe courante et celui de la précédente, pondéré par la part de la fenêtre précédente encore
 * couverte. Mémoire O(1) par clé, pas de rafale permise à la frontière de deux fenêtres.
 *
 * Clé : `user:<id>` si la requête est authentifiée, sinon `ip:<adresse>` (IPv6 regroupée par /64).
 * Les mutations et les lectures ont des compteurs séparés, les mutations étant plus strictes. Chaque
 * appel d'un lot tRPC compte. Le type `login` limite les tentatives de connexion par email (clé
 * `email:<empreinte>`), en plus de la limite par adresse IP de Better Auth.
 *
 * Mémoire bornée : au plus `maxKeys` clés. Les clés échues (deux fenêtres sans appel) sont balayées
 * au plus une fois par fenêtre ; si la table est pleine malgré tout, la clé la moins récemment utilisée est évincée (une clé évincée
 * repart de zéro : c'est le prix d'une mémoire bornée face à un afflux d'adresses).
 *
 * Stockage en mémoire du processus : valable pour UNE instance de l'API. Avec plusieurs instances,
 * chaque instance applique sa propre limite (la limite effective est multipliée par le nombre
 * d'instances) et les compteurs repartent de zéro à chaque redémarrage. Pour du multi-instances,
 * implémenter `RateLimiter` sur un stockage partagé (Redis ou table PostgreSQL).
 */

export type RateLimitKind = "query" | "mutation" | "login" | "export" | "widget";

export interface RateLimitRule {
  /** Durée de la fenêtre, en millisecondes. */
  windowMs: number;
  /** Nombre maximal d'appels dans une fenêtre glissante. */
  max: number;
}

export interface RateLimitConfig extends Record<RateLimitKind, RateLimitRule> {
  enabled: boolean;
  /** Nombre maximal de clés en mémoire (défaut : DEFAULT_MAX_KEYS). */
  maxKeys?: number;
}

export const DEFAULT_RATE_LIMITS: Record<RateLimitKind, RateLimitRule> = {
  query: { windowMs: 60_000, max: 300 },
  mutation: { windowMs: 60_000, max: 60 },
  /** Par email : 10 tentatives de connexion par quart d'heure glissant. */
  login: { windowMs: 15 * 60_000, max: 10 },
  /** Export Excel / CSV : requête coûteuse, 10 fichiers par minute. */
  export: { windowMs: 60_000, max: 10 },
  /** Widget de bureau : par adresse avant la recherche du jeton, puis par jeton. */
  widget: { windowMs: 60_000, max: 30 },
};

export const DEFAULT_MAX_KEYS = 50_000;

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterMs: number };

export interface RateLimiter {
  readonly enabled: boolean;
  /** Nombre de clés en mémoire (supervision, tests). */
  size(): number;
  hit(key: string, kind: RateLimitKind): RateLimitResult;
}

interface Bucket {
  kind: RateLimitKind;
  windowStart: number;
  current: number;
  previous: number;
}

export function createRateLimiter(
  config: RateLimitConfig,
  now: () => number = Date.now,
): RateLimiter {
  const maxKeys = Math.max(1, config.maxKeys ?? DEFAULT_MAX_KEYS);
  const minWindowMs = Math.min(
    config.query.windowMs,
    config.mutation.windowMs,
    config.login.windowMs,
    config.export.windowMs,
    config.widget.windowMs,
  );
  // Map : ordre d'insertion = ordre d'utilisation (chaque accès réinsère la clé en fin de table).
  const buckets = new Map<string, Bucket>();
  let lastSweep = Number.NEGATIVE_INFINITY;

  /** Supprime les clés dont les deux dernières fenêtres sont échues ; au plus une fois par fenêtre. */
  function sweep(t: number) {
    if (t - lastSweep < minWindowMs) return;
    lastSweep = t;
    for (const [key, b] of buckets) {
      if (t - b.windowStart >= 2 * config[b.kind].windowMs) buckets.delete(key);
    }
  }

  function makeRoom(t: number) {
    if (buckets.size < maxKeys) return;
    sweep(t);
    // Toujours plein : éviction LRU (première clé de la Map).
    while (buckets.size >= maxKeys) {
      const oldest = buckets.keys().next();
      if (oldest.done) break;
      buckets.delete(oldest.value);
    }
  }

  return {
    enabled: config.enabled,
    size: () => buckets.size,
    hit(key, kind) {
      if (!config.enabled) return { allowed: true };
      const { windowMs, max } = config[kind];
      const t = now();
      sweep(t); // au plus une fois par fenêtre : une clé échue ne reste pas indéfiniment en mémoire
      const id = `${kind}|${key}`;
      const windowStart = t - (t % windowMs);
      let b = buckets.get(id);
      if (b) {
        buckets.delete(id); // réinsertion en fin de table (LRU)
      } else {
        makeRoom(t);
        b = { kind, windowStart, current: 0, previous: 0 };
      }
      buckets.set(id, b);
      if (b.windowStart !== windowStart) {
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
