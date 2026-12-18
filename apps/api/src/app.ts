import { createHash } from "node:crypto";
import type { Database } from "@krab/db";
import { getConnInfo } from "@hono/node-server/conninfo";
import { trpcServer } from "@hono/trpc-server";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { type Auth, CLIENT_IP_HEADER } from "./auth";
import { createProxyMatcher, rateLimitIpKey, resolveClientIp } from "./client-ip";
import type { Env } from "./env";
import {
  RATE_LIMIT_MESSAGE,
  type RateLimiter,
  createRateLimiter,
  rateLimitConfigFor,
} from "./rate-limit";
import { appRouter } from "./router";
import { RateLimitError } from "./trpc";

/** Taille maximale d'un corps de requête sur /trpc et /api/auth (audit E1). */
export const MAX_BODY_BYTES = 100 * 1024;
/** Nombre maximal d'appels dans un lot tRPC (audit E1). */
export const MAX_BATCH_SIZE = 20;

type AppEnv = { Variables: { clientIp: string | null } };

/** Adresse de la connexion TCP ; `null` hors serveur Node (tests via app.request sans bindings). */
function tcpRemoteAddress(c: Context): string | null {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

/** Requête transmise à Better Auth : l'en-tête interne est toujours réécrit, jamais celui du client. */
function withClientIp(req: Request, ip: string | null): Request {
  const headers = new Headers(req.headers);
  headers.delete(CLIENT_IP_HEADER);
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  return new Request(req, { headers });
}

const tooManyRequests = (retryAfterMs: number) => {
  const seconds = String(Math.max(1, Math.ceil(retryAfterMs / 1000)));
  return new Response(JSON.stringify({ code: "TOO_MANY_REQUESTS", message: RATE_LIMIT_MESSAGE }), {
    status: 429,
    headers: {
      "Content-Type": "application/json",
      "Retry-After": seconds,
      "X-Retry-After": seconds,
    },
  });
};

export function createApp({
  db,
  auth,
  env,
  rateLimiter = createRateLimiter(rateLimitConfigFor(env.NODE_ENV)),
  remoteAddress = tcpRemoteAddress,
}: {
  db: Database;
  auth: Auth;
  env: Env;
  /** Injectable pour les tests ; par défaut, active seulement en production. */
  rateLimiter?: RateLimiter;
  /**
   * Adresse de la connexion vue par l'API. Par défaut : la connexion TCP (serveur Node, index.ts).
   * Remplacée par vercel.ts quand l'API tourne dans une fonction Vercel, sans socket accessible.
   */
  remoteAddress?: (c: Context) => string | null;
}) {
  const app = new Hono<AppEnv>();
  const isTrustedProxy = createProxyMatcher(env.TRUSTED_PROXIES);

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

  // C1 : adresse du client = connexion TCP ; X-Forwarded-For seulement via un proxy de confiance.
  app.use("*", async (c, next) => {
    c.set(
      "clientIp",
      resolveClientIp({
        remoteAddress: remoteAddress(c),
        forwardedFor: c.req.header("x-forwarded-for"),
        isTrustedProxy,
      }),
    );
    await next();
  });

  // E1 : corps borné avant toute lecture (JSON, superjson, Better Auth).
  const limitBody = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) =>
      c.json(
        {
          code: "PAYLOAD_TOO_LARGE",
          message: `Requête trop volumineuse (${MAX_BODY_BYTES / 1024} Ko au plus).`,
        },
        413,
      ),
  });
  app.use("/trpc/*", limitBody);
  app.use("/api/auth/*", limitBody);

  app.get("/health", (c) => c.json({ status: "ok" }));

  // C1 : tentatives de connexion limitées par email, en plus de la limite par IP de Better Auth
  // (freine la force brute répartie sur de nombreuses adresses).
  app.post("/api/auth/sign-in/email", async (c, next) => {
    if (!rateLimiter.enabled) return next();
    let email: unknown;
    try {
      email = ((await c.req.raw.clone().json()) as { email?: unknown } | null)?.email;
    } catch {
      return next(); // corps invalide : Better Auth répond 400
    }
    if (typeof email !== "string") return next();
    const digest = createHash("sha256").update(email.trim().toLowerCase()).digest("base64url");
    const result = rateLimiter.hit(`email:${digest}`, "login");
    if (!result.allowed) return tooManyRequests(result.retryAfterMs);
    return next();
  });

  app.on(["GET", "POST"], "/api/auth/*", (c) =>
    auth.handler(withClientIp(c.req.raw, c.get("clientIp"))),
  );

  app.use(
    "/trpc/*",
    trpcServer({
      router: appRouter,
      endpoint: "/trpc",
      maxBatchSize: MAX_BATCH_SIZE,
      createContext: async (_opts, c) => {
        const ip = (c as Context<AppEnv>).get("clientIp");
        return {
          db,
          session: await auth.api.getSession({ headers: c.req.raw.headers }),
          rateLimiter,
          clientIp: ip ? rateLimitIpKey(ip) : null,
        };
      },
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
