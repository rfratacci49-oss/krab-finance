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
import { ExportTooLargeError, buildExport } from "./services/export";
import { registerWidgetRoutes } from "./widget";
import { RateLimitError } from "./trpc";
import { exportInput } from "@krab/validation";
import { TRPCError } from "@trpc/server";

/** Taille maximale d'un corps de requête sur /trpc et /api/auth (audit E1). */
export const MAX_BODY_BYTES = 100 * 1024;
/** Nombre maximal d'appels dans un lot tRPC (audit E1). */
export const MAX_BATCH_SIZE = 20;
/** Corps maximal de l'aperçu d'import (2 000 lignes de relevé). */
export const MAX_IMPORT_PREVIEW_BYTES = 1024 * 1024;
export const MAX_CONCURRENT_EXPORTS = 2;

function createSemaphore(max: number) {
  let used = 0;
  return {
    tryAcquire: () => (used < max ? (used++, true) : false),
    release: () => {
      used = Math.max(0, used - 1);
    },
  };
}

export type AppEnv = { Variables: { clientIp: string | null } };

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
  /** Exports simultanés sur l'instance : la génération est coûteuse en mémoire. */
  const exportSlots = createSemaphore(MAX_CONCURRENT_EXPORTS);

  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      origin: env.TRUSTED_ORIGINS,
      credentials: true,
      allowHeaders: ["Content-Type", "Authorization"],
      allowMethods: ["GET", "POST", "OPTIONS"],
      exposeHeaders: ["Retry-After"],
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
  // Aperçu d'import : tout un relevé (2 000 lignes au plus) en un appel, pour un rapprochement un
  // pour un sur l'ensemble ; borne plus large réservée à cette procédure.
  const limitImportPreview = bodyLimit({
    maxSize: MAX_IMPORT_PREVIEW_BYTES,
    onError: (c) =>
      c.json(
        {
          code: "PAYLOAD_TOO_LARGE",
          message: "Relevé trop volumineux : importe-le en plusieurs fois.",
        },
        413,
      ),
  });
  app.use("/trpc/*", (c, next) =>
    c.req.path.slice("/trpc/".length).split(",").includes("bankImport.preview")
      ? limitImportPreview(c, next)
      : limitBody(c, next),
  );
  app.use("/api/auth/*", limitBody);

  app.get("/health", (c) => c.json({ status: "ok" }));

  // Export Excel / CSV (route Hono, ADR 0002) : fichier construit à la demande, jamais stocké.
  app.get("/export/operations", async (c) => {
    // Appel par fetch() du client seulement : une navigation (lien, formulaire, fenêtre ouverte par
    // un site tiers avec le cookie de session) est refusée.
    const mode = c.req.header("sec-fetch-mode");
    if (mode === "navigate" || mode === "nested-navigate") {
      return c.json({ code: "FORBIDDEN", message: "Requête refusée." }, 403);
    }
    if (rateLimiter.enabled) {
      const ip = c.get("clientIp");
      const result = rateLimiter.hit(`ip:${ip ? rateLimitIpKey(ip) : "inconnue"}`, "query");
      if (!result.allowed) return tooManyRequests(result.retryAfterMs);
    }
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session) return c.json({ code: "UNAUTHORIZED", message: "Connexion requise." }, 401);
    if (rateLimiter.enabled) {
      const result = rateLimiter.hit(`user:${session.user.id}`, "export");
      if (!result.allowed) return tooManyRequests(result.retryAfterMs);
    }
    const parsed = exportInput.safeParse(c.req.query());
    if (!parsed.success) {
      return c.json(
        {
          code: "BAD_REQUEST",
          message: parsed.error.issues[0]?.message ?? "Paramètres invalides.",
        },
        400,
      );
    }
    if (!exportSlots.tryAcquire()) {
      return c.json(
        {
          code: "SERVICE_UNAVAILABLE",
          message: "Trop d'exports en cours : réessaie dans un instant.",
        },
        503,
        { "Retry-After": "5" },
      );
    }
    try {
      const file = await buildExport(db, session.user.id, parsed.data);
      // Vue sur le tampon, sans copie (Buffer : ArrayBuffer ordinaire, jamais partagé).
      const body =
        typeof file.body === "string"
          ? file.body
          : new Uint8Array(
              file.body.buffer as ArrayBuffer,
              file.body.byteOffset,
              file.body.byteLength,
            );
      return c.body(body, 200, {
        "Content-Type": file.contentType,
        "Content-Disposition": `attachment; filename="${file.filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
    } catch (e) {
      if (e instanceof ExportTooLargeError) {
        return c.json({ code: "PAYLOAD_TOO_LARGE", message: e.message }, 413);
      }
      if (e instanceof TRPCError && e.code === "NOT_FOUND") {
        return c.json({ code: e.code, message: e.message }, 404);
      }
      throw e;
    } finally {
      exportSlots.release();
    }
  });

  registerWidgetRoutes(app, { db, rateLimiter, tooManyRequests });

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
