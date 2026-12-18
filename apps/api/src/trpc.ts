import type { Database } from "@krab/db";
import { TRPCError, initTRPC } from "@trpc/server";
import superjson from "superjson";
import { ZodError } from "zod";
import type { Auth } from "./auth";
import { RATE_LIMIT_MESSAGE, type RateLimiter } from "./rate-limit";

export interface Context {
  db: Database;
  session: Awaited<ReturnType<Auth["api"]["getSession"]>>;
  /** Limitation de débit appliquée à chaque procédure (voir rate-limit.ts). */
  rateLimiter: RateLimiter;
  /** Adresse du client (IPv6 regroupée par /64), clé de limitation sans session. */
  clientIp: string | null;
  /** Horloge injectable (tests) : date du jour « AAAA-MM-JJ ». Défaut : date à Paris. */
  today?: () => string;
}

/** Erreur 429 ; `cause` transporte le délai pour l'en-tête Retry-After. */
export class RateLimitError extends Error {
  constructor(readonly retryAfterMs: number) {
    super("rate limited");
    this.name = "RateLimitError";
  }
}

const t = initTRPC.context<Context>().create({
  // superjson : sérialise les `bigint` (montants en centimes) sans perte.
  transformer: superjson,
  errorFormatter({ shape, error, path }) {
    const internal = error.code === "INTERNAL_SERVER_ERROR";
    // Journal minimal : jamais les paramètres SQL (montants, libellés) ni l'objet d'erreur complet.
    if (internal)
      console.error(
        JSON.stringify({
          path,
          code: error.code,
          cause: error.cause?.name ?? null,
          at: new Date().toISOString(),
        }),
      );
    return {
      ...shape,
      // Ne jamais renvoyer au client le détail d'une erreur interne (requête SQL, paramètres…).
      message: internal ? "Erreur interne, réessaie plus tard." : shape.message,
      data: {
        ...shape.data,
        stack: undefined,
        zodError: error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

export const router = t.router;

/** Par utilisateur connecté, sinon par adresse IP ; compteurs distincts pour lectures et mutations. */
const rateLimited = t.middleware(({ ctx, type, next }) => {
  if (ctx.rateLimiter.enabled) {
    const key = ctx.session ? `user:${ctx.session.user.id}` : `ip:${ctx.clientIp ?? "inconnue"}`;
    const result = ctx.rateLimiter.hit(key, type === "mutation" ? "mutation" : "query");
    if (!result.allowed) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: RATE_LIMIT_MESSAGE,
        cause: new RateLimitError(result.retryAfterMs),
      });
    }
  }
  return next();
});

export const publicProcedure = t.procedure.use(rateLimited);

/** Toute procédure protégée reçoit `ctx.userId` : les requêtes DOIVENT filtrer dessus. */
export const protectedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (!ctx.session) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Connexion requise" });
  }
  return next({ ctx: { ...ctx, userId: ctx.session.user.id, user: ctx.session.user } });
});
