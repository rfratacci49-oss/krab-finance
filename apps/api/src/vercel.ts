/**
 * Point d'entrée de l'API quand elle est servie par une fonction Vercel, sur le même domaine que le
 * site Web (voir docs/deploiement.md). Le serveur Node autonome (index.ts) reste utilisé en local.
 *
 * Pourquoi le même domaine : les offres gratuites donnent des sous-domaines de *.vercel.app,
 * *.onrender.com…, qui sont sur la Public Suffix List. Un site et une API sur deux de ces domaines
 * sont « cross-site » : le cookie de session (SameSite=Lax) ne serait pas envoyé.
 *
 * Adresse du client (audit C1) : une fonction Vercel n'a pas de socket accessible. Vercel écrase
 * X-Forwarded-For et X-Real-IP avec l'adresse publique du visiteur et ne transmet jamais celles
 * fournies par le client (https://vercel.com/docs/headers/request-headers#x-forwarded-for). On lit
 * donc X-Real-IP, uniquement quand la plateforme est bien Vercel (variable VERCEL=1, posée par
 * Vercel). Ailleurs, l'adresse reste inconnue (`null`) plutôt que de croire un en-tête falsifiable.
 * Attention : `vercel dev` en local pose aussi VERCEL=1 ; l'en-tête y est alors falsifiable (sans
 * impact en production).
 *
 * Module Node (via app.ts) : ne pas l'importer depuis un fichier atteint par le type AppRouter.
 */
import { isIP } from "node:net";
import { createDb } from "@krab/db";
import type { Context } from "hono";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { normalizeIp } from "./client-ip";
import { loadEnv } from "./env";

/** Adresse du visiteur fournie par Vercel ; `null` hors Vercel ou si la valeur est invalide. */
export function vercelRemoteAddress(
  c: Pick<Context, "req">,
  platform: string | undefined = process.env.VERCEL,
): string | null {
  if (platform !== "1") return null;
  const value = c.req.header("x-real-ip");
  if (!value) return null;
  const ip = normalizeIp(value);
  return isIP(ip) === 0 ? null : ip;
}

let app: ReturnType<typeof createApp> | undefined;

/** Application créée au premier appel puis réutilisée par l'instance (Fluid compute). */
function getApp() {
  if (!app) {
    const env = loadEnv();
    const { db } = createDb(env.DATABASE_URL, {
      statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS,
    });
    const auth = createAuth(db, env);
    app = createApp({ db, auth, env, remoteAddress: (c) => vercelRemoteAddress(c) });
  }
  return app;
}

/** Gestionnaire de requêtes (Request → Response), branché sur /api/auth/* et /trpc/* par le Web. */
export function handleApiRequest(request: Request): Response | Promise<Response> {
  return getApp().fetch(request);
}
