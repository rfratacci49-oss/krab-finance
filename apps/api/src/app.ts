import type { Database } from "@krab/db";
import { getConnInfo } from "@hono/node-server/conninfo";
import { trpcServer } from "@hono/trpc-server";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { Auth } from "./auth";
import type { Env } from "./env";
import { type RateLimiter, createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import { RateLimitError } from "./trpc";

/** Adresse de la connexion TCP (pas d'en-tête X-Forwarded-For : falsifiable sans proxy de confiance). */
function clientIp(c: Parameters<typeof getConnInfo>[0]): string | null {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null; // hors serveur Node (tests via app.request)
  }
}

export function createApp({
  db,
  auth,
  env,
  rateLimiter = createRateLimiter(rateLimitConfigFor(env.NODE_ENV)),
}: {
  db: Database;
  auth: Auth;
  env: Env;
  /** Injectable pour les tests ; par défaut, active seulement en production. */
  rateLimiter?: RateLimiter;
}) {
  const app = new Hono();

  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      origin: env.TRUSTED_ORIGINS,
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "OPTIONS"],
    }),
  );

  app.get("/health", (c) => c.json({ status: "ok" }));

  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));

  app.use(
    "/trpc/*",
    trpcServer({
      router: appRouter,
      endpoint: "/trpc",
      createContext: async (_opts, c) => ({
        db,
        session: await auth.api.getSession({ headers: c.req.raw.headers }),
        rateLimiter,
        clientIp: clientIp(c),
      }),
      responseMeta({ errors }) {
        const limited = errors.find((e) => e.cause instanceof RateLimitError);
        if (!limited) return {};
        const seconds = Math.ceil((limited.cause as RateLimitError).retryAfterMs / 1000);
        return { headers: new Headers({ "Retry-After": String(Math.max(1, seconds)) }) };
      },
    }),
  );

  return app;
}
