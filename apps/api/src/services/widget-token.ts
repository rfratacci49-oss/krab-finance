/**
 * Jetons de widget : création, liste, révocation et vérification. Atteint par le type AppRouter :
 * pas de module Node ici (Web Crypto global seulement).
 */
import { and, desc, eq, gt, isNull, lt, or, schema } from "@krab/db";
import { TRPCError } from "@trpc/server";
import { type Db, type Tx, notFound } from "./common";

const { user, widgetToken } = schema;

export const WIDGET_TOKEN_PREFIX = "kfw_";
export const WIDGET_TOKEN_DAYS = 180;
/** Jetons actifs au plus par utilisateur. */
export const MAX_WIDGET_TOKENS = 5;
/** `last_used_at` n'est réécrit qu'une fois par période, pas à chaque lecture. */
const LAST_USED_PRECISION_MS = 5 * 60_000;

/** Préfixe + 32 octets aléatoires en base64url (43 caractères). */
const TOKEN_FORMAT = /^kfw_[A-Za-z0-9_-]{43}$/;

const publicColumns = {
  id: widgetToken.id,
  createdAt: widgetToken.createdAt,
  expiresAt: widgetToken.expiresAt,
  lastUsedAt: widgetToken.lastUsedAt,
};

function generateToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const base64 = btoa(String.fromCharCode(...bytes));
  return WIDGET_TOKEN_PREFIX + base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** SHA-256 suffit : le jeton porte 256 bits d'aléa, contrairement à un mot de passe. */
async function hashToken(token: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const active = (userId: string, now: Date) =>
  and(
    eq(widgetToken.userId, userId),
    isNull(widgetToken.revokedAt),
    gt(widgetToken.expiresAt, now),
  );

/** Jetons actifs, sans jeton ni empreinte. */
export function listWidgetTokens(db: Db, userId: string, now = new Date()) {
  return db
    .select(publicColumns)
    .from(widgetToken)
    .where(active(userId, now))
    .orderBy(desc(widgetToken.createdAt));
}

/** Le jeton en clair n'existe que dans cette réponse. */
export async function createWidgetToken(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  now = new Date(),
) {
  const token = generateToken();
  const tokenHash = await hashToken(token);
  const created = await db.transaction(async (tx) => {
    // Verrou sur l'utilisateur : le plafond tient même avec des créations simultanées.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    if ((await listWidgetTokens(tx, userId, now)).length >= MAX_WIDGET_TOKENS)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `Tu as déjà ${MAX_WIDGET_TOKENS} jetons actifs. Révoque-en un avant d'en créer un autre.`,
      });
    const [row] = await tx
      .insert(widgetToken)
      .values({
        userId,
        tokenHash,
        createdAt: now,
        expiresAt: new Date(now.getTime() + WIDGET_TOKEN_DAYS * 86_400_000),
      })
      .returning(publicColumns);
    return row!;
  });
  return { ...created, token };
}

export async function revokeWidgetToken(db: Db, userId: string, id: string, now = new Date()) {
  const [row] = await db
    .update(widgetToken)
    .set({ revokedAt: now })
    .where(
      and(eq(widgetToken.id, id), eq(widgetToken.userId, userId), isNull(widgetToken.revokedAt)),
    )
    .returning({ id: widgetToken.id });
  if (!row) throw notFound("Jeton");
  return row;
}

export type WidgetTokenCheck =
  | { status: "valid"; id: string; userId: string; currency: string }
  | { status: "expired" }
  | { status: "invalid" };

/**
 * La recherche porte sur l'empreinte, jamais sur le jeton : le temps de comparaison de l'index ne
 * renseigne pas sur un jeton valide, car on ne peut pas choisir une empreinte voisine d'une autre.
 */
export async function checkWidgetToken(
  db: Db,
  token: string,
  now = new Date(),
): Promise<WidgetTokenCheck> {
  if (!TOKEN_FORMAT.test(token)) return { status: "invalid" };
  const [row] = await db
    .select({
      id: widgetToken.id,
      userId: widgetToken.userId,
      expiresAt: widgetToken.expiresAt,
      revokedAt: widgetToken.revokedAt,
      currency: user.defaultCurrency,
    })
    .from(widgetToken)
    .innerJoin(user, eq(user.id, widgetToken.userId))
    .where(eq(widgetToken.tokenHash, await hashToken(token)));
  if (!row || row.revokedAt) return { status: "invalid" };
  if (row.expiresAt <= now) return { status: "expired" };
  await db
    .update(widgetToken)
    .set({ lastUsedAt: now })
    .where(
      and(
        eq(widgetToken.id, row.id),
        or(
          isNull(widgetToken.lastUsedAt),
          lt(widgetToken.lastUsedAt, new Date(now.getTime() - LAST_USED_PRECISION_MS)),
        ),
      ),
    );
  return { status: "valid", id: row.id, userId: row.userId, currency: row.currency };
}
