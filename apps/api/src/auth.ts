import { expo } from "@better-auth/expo";
import { type Database, createDefaultCategories, eq, schema } from "@krab/db";
import { MAX_USER_NAME_LENGTH } from "@krab/validation";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { Env } from "./env";

/**
 * En-tête interne portant l'adresse du client calculée par l'API (client-ip.ts), lu par Better Auth.
 * app.ts le réécrit à chaque requête : une valeur envoyée par le client n'est jamais transmise.
 */
export const CLIENT_IP_HEADER = "x-krab-client-ip";

const MAX_IMAGE_URL_LENGTH = 2048;

/**
 * Contrôles d'entrée avant les points d'accès Better Auth :
 * - longueur du nom et de l'image (inscription, profil) ;
 * - suppression de compte : mot de passe obligatoire (Better Auth l'accepte sinon avec une session
 *   récente) et pas de suppression par jeton (aucun envoi d'email configuré).
 */
const beforeHook = createAuthMiddleware(async (ctx) => {
  const body = (ctx.body ?? {}) as Record<string, unknown>;
  if (ctx.path === "/sign-up/email" || ctx.path === "/update-user") {
    if (typeof body.name === "string" && body.name.trim().length > MAX_USER_NAME_LENGTH)
      throw new APIError("BAD_REQUEST", {
        message: `Le nom ne doit pas dépasser ${MAX_USER_NAME_LENGTH} caractères`,
      });
    if (typeof body.image === "string" && body.image.length > MAX_IMAGE_URL_LENGTH)
      throw new APIError("BAD_REQUEST", { message: "Image invalide" });
  }
  if (ctx.path === "/delete-user") {
    if (typeof body.password !== "string" || body.password.length === 0 || body.token !== undefined)
      throw new APIError("BAD_REQUEST", {
        message: "Saisis ton mot de passe pour confirmer la suppression du compte",
      });
  }
});

export function createAuth(db: Database, env: Env) {
  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    trustedOrigins: env.TRUSTED_ORIGINS,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.authAccount,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 jours
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: env.NODE_ENV === "production",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60, max: 5 },
        // Vérifient le mot de passe : même règle que la connexion.
        "/delete-user": { window: 60, max: 5 },
        "/change-password": { window: 60, max: 5 },
      },
    },
    user: {
      // RGPD (art. 17) : POST /api/auth/delete-user { password } — voir docs/api.md.
      deleteUser: {
        enabled: true,
        /**
         * Suppression atomique (une transaction SQL) : d'abord les transactions (leurs ventilations
         * suivent en cascade), puis l'utilisateur, dont la cascade efface sessions, identifiants,
         * comptes, catégories, budgets, projets et journal d'audit. Les clés transaction → compte et
         * ventilation → catégorie restent en NO ACTION : une suppression isolée d'un compte ou d'une
         * catégorie utilisés est refusée. Better Auth vérifie ensuite que l'utilisateur a disparu.
         */
        beforeDelete: async (user) => {
          await db.transaction(async (tx) => {
            await tx.delete(schema.transaction).where(eq(schema.transaction.userId, user.id));
            await tx.delete(schema.user).where(eq(schema.user.id, user.id));
          });
        },
      },
    },
    hooks: { before: beforeHook },
    advanced: {
      // C1 : adresse du client calculée par l'API (connexion TCP, ou proxy de confiance) et posée
      // dans un en-tête interne, réécrit à chaque requête (voir client-ip.ts et app.ts).
      ipAddress: {
        ipAddressHeaders: [CLIENT_IP_HEADER],
        ipv6Subnet: 64,
      },
      useSecureCookies: env.NODE_ENV === "production",
      defaultCookieAttributes: { sameSite: "lax", httpOnly: true },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await createDefaultCategories(db, user.id);
          },
        },
      },
    },
    plugins: [expo()],
  });
}

export type Auth = ReturnType<typeof createAuth>;
