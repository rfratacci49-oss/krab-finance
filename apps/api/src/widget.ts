/**
 * GET /api/widget/budget : reste à dépenser et budget prévu du mois, pour un widget de bureau.
 *
 * Seul accès par jeton de l'API (`Authorization: Bearer kfw_…`). La session par cookie n'y donne pas
 * droit, et le jeton n'est lu nulle part ailleurs. Un jeton placé dans l'URL est ignoré.
 */
import type { Database } from "@krab/db";
import { monthKeyOf } from "@krab/domain";
import type { Context, Hono } from "hono";
import type { AppEnv } from "./app";
import { rateLimitIpKey } from "./client-ip";
import type { RateLimiter } from "./rate-limit";
import { getBudget } from "./services/budget";
import { todayInParis } from "./services/recurring";
import { checkWidgetToken } from "./services/widget-token";

export function registerWidgetRoutes(
  app: Hono<AppEnv>,
  {
    db,
    rateLimiter,
    tooManyRequests,
  }: {
    db: Database;
    rateLimiter: RateLimiter;
    tooManyRequests: (retryAfterMs: number) => Response;
  },
) {
  const unauthorized = (c: Context, code: "UNAUTHORIZED" | "TOKEN_EXPIRED", message: string) =>
    c.json({ code, message }, 401, { "WWW-Authenticate": "Bearer" });

  // Montants personnels : aucune réponse (erreurs comprises) n'est gardée en cache.
  app.use("/api/widget/*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  app.get("/api/widget/budget", async (c) => {
    // Par adresse d'abord : freine les essais de jetons avant toute requête SQL.
    const ip = c.get("clientIp");
    const byIp = rateLimiter.hit(`ip:${ip ? rateLimitIpKey(ip) : "inconnue"}`, "widget");
    if (!byIp.allowed) return tooManyRequests(byIp.retryAfterMs);

    const token = /^Bearer (\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
    if (!token) return unauthorized(c, "UNAUTHORIZED", "Jeton requis.");
    const check = await checkWidgetToken(db, token);
    if (check.status === "expired") return unauthorized(c, "TOKEN_EXPIRED", "Jeton expiré.");
    if (check.status === "invalid") return unauthorized(c, "UNAUTHORIZED", "Jeton invalide.");
    const byToken = rateLimiter.hit(`token:${check.id}`, "widget");
    if (!byToken.allowed) return tooManyRequests(byToken.retryAfterMs);

    const budget = await getBudget(db, check.userId, monthKeyOf(todayInParis()));
    // Centimes en texte (ADR 0004) ; `null` : aucun budget créé pour ce mois.
    return c.json({
      leftToSpend: budget ? budget.summary.leftToSpend.toString() : null,
      planned: budget ? budget.summary.variablePlanned.toString() : null,
      currency: check.currency,
    });
  });
}
