/**
 * Jeton de widget : lecture seule du budget du mois et rien d'autre. Base PostgreSQL réelle
 * (DATABASE_URL, base migrée).
 */
import { createDb, eq, schema } from "@krab/db";
import { monthKeyOf } from "@krab/domain";
import superjson from "superjson";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadEnv } from "./env";
import { DEFAULT_RATE_LIMITS, createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import { todayInParis } from "./services/recurring";
import { MAX_WIDGET_TOKENS, createWidgetToken } from "./services/widget-token";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3000";
const PATH = "/api/widget/budget";

suite("widget de bureau", () => {
  const env = loadEnv({
    DATABASE_URL: url,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    BETTER_AUTH_URL: "http://localhost:3001",
    TRUSTED_ORIGINS: ORIGIN,
    NODE_ENV: "test",
  });
  const { db, client } = createDb(env.DATABASE_URL);
  const auth = createAuth(db, env);
  const app = createApp({ db, auth, env });
  afterAll(() => client.end());

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const read = (token: string, target = app) => target.request(PATH, { headers: bearer(token) });

  /** Utilisateur inscrit, avec une enveloppe « Courses » de `planned` et une dépense de `spent`. */
  async function userWithBudget(planned?: string, spent?: string) {
    const email = `widget-${crypto.randomUUID()}@example.test`;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: ORIGIN },
      body: JSON.stringify({ email, password: "un-mot-de-passe-solide", name: "Krab" }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, email));
    const userId = u!.id;
    const api = appRouter.createCaller({
      db,
      session: { user: { id: userId, name: "Krab", email } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
    } as unknown as Context);
    if (planned) {
      const today = todayInParis();
      const categoryId = (await api.category.list()).find((c) => c.name === "Courses")!.id;
      await api.budget.upsertLine({
        month: monthKeyOf(today),
        name: "Courses",
        categoryId,
        planned,
      });
      if (spent) {
        const account = await api.account.create({
          name: "Courant",
          type: "checking",
          openingDate: "2026-01-01",
        });
        await api.transaction.create({
          type: "expense",
          accountId: account.id,
          amount: spent,
          date: today,
          label: "Marché",
          splits: [{ amount: spent, categoryId }],
        });
      }
    }
    return { userId, cookie, api };
  }

  const expectRefused = async (res: Response, code = "UNAUTHORIZED") => {
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("www-authenticate")).toBe("Bearer");
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["code", "message"]);
    expect(body.code).toBe(code);
  };

  it("jeton valide : seulement reste à dépenser, budget prévu et devise, sans cache", async () => {
    const { api } = await userWithBudget("300", "12,34");
    const { token } = await api.widgetToken.create();
    const res = await read(token);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ leftToSpend: "28766", planned: "30000", currency: "EUR" });
  });

  it("aucun budget ce mois-ci : montants nuls, sans en créer un", async () => {
    const { api, userId } = await userWithBudget();
    const { token } = await api.widgetToken.create();
    expect(await (await read(token)).json()).toEqual({
      leftToSpend: null,
      planned: null,
      currency: "EUR",
    });
    const periods = await db
      .select()
      .from(schema.budgetPeriod)
      .where(eq(schema.budgetPeriod.userId, userId));
    expect(periods).toHaveLength(0);
  });

  it("jeton absent, faux ou mal placé : refusé", async () => {
    const { api, cookie } = await userWithBudget("300");
    const { token } = await api.widgetToken.create();
    await expectRefused(await app.request(PATH));
    await expectRefused(await read("kfw_" + "A".repeat(43)));
    await expectRefused(await read("n'importe quoi"));
    // Un caractère changé, un jeton tronqué ou allongé.
    await expectRefused(
      await read(token.slice(0, 10) + (token[10] === "A" ? "B" : "A") + token.slice(11)),
    );
    await expectRefused(await read(token.slice(0, -1)));
    await expectRefused(await read(`${token}A`));
    // Dans l'URL, en Basic, sans schéma ou en cookie ; et une session seule ne suffit pas.
    await expectRefused(await app.request(`${PATH}?token=${token}&access_token=${token}`));
    await expectRefused(await app.request(PATH, { headers: { Authorization: `Basic ${token}` } }));
    await expectRefused(await app.request(PATH, { headers: { Authorization: token } }));
    await expectRefused(await app.request(PATH, { headers: { Cookie: `token=${token}` } }));
    await expectRefused(await app.request(PATH, { headers: { Cookie: cookie } }));
  });

  it("seule l'empreinte est stockée ; la liste ne montre ni jeton ni empreinte", async () => {
    const { api, userId } = await userWithBudget();
    const { token } = await api.widgetToken.create();
    const [row] = await db
      .select()
      .from(schema.widgetToken)
      .where(eq(schema.widgetToken.userId, userId));
    expect(row!.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token);
    // L'empreinte ne sert pas de jeton.
    await expectRefused(await read(row!.tokenHash));
    const [listed] = await api.widgetToken.list();
    expect(Object.keys(listed!).sort()).toEqual(["createdAt", "expiresAt", "id", "lastUsedAt"]);
  });

  it("jeton expiré : code dédié, à la seconde près", async () => {
    const { userId } = await userWithBudget("300");
    const { id, token } = await createWidgetToken(db, userId);
    const expireAt = (date: Date) =>
      db.update(schema.widgetToken).set({ expiresAt: date }).where(eq(schema.widgetToken.id, id));
    await expireAt(new Date(Date.now() + 60_000));
    expect((await read(token)).status).toBe(200);
    await expireAt(new Date(Date.now() - 1_000));
    await expectRefused(await read(token), "TOKEN_EXPIRED");
  });

  it("jeton révoqué : refusé aussitôt, retiré de la liste, une seule révocation", async () => {
    const { api } = await userWithBudget("300");
    const kept = await api.widgetToken.create();
    const { id, token } = await api.widgetToken.create();
    expect((await read(token)).status).toBe(200);
    await api.widgetToken.revoke({ id });
    await expectRefused(await read(token));
    expect((await read(kept.token)).status).toBe(200);
    expect((await api.widgetToken.list()).map((t) => t.id)).toEqual([kept.id]);
    await expect(api.widgetToken.revoke({ id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("isolation : chacun lit son budget, voit et révoque ses seuls jetons", async () => {
    const alice = await userWithBudget("300", "100");
    const bob = await userWithBudget("50");
    const a = await alice.api.widgetToken.create();
    const b = await bob.api.widgetToken.create();
    expect(await (await read(a.token)).json()).toMatchObject({ leftToSpend: "20000" });
    expect(await (await read(b.token)).json()).toMatchObject({ leftToSpend: "5000" });
    expect((await bob.api.widgetToken.list()).map((t) => t.id)).toEqual([b.id]);
    await expect(bob.api.widgetToken.revoke({ id: a.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect((await read(a.token)).status).toBe(200);
  });

  it("le jeton n'ouvre aucune autre route", async () => {
    const { api, userId } = await userWithBudget("300");
    const { id, token } = await api.widgetToken.create();
    const month = encodeURIComponent(
      JSON.stringify(superjson.serialize({ month: monthKeyOf(todayInParis()) })),
    );
    const asCookie = {
      Cookie: `better-auth.session_token=${token}; __Secure-better-auth.session_token=${token}`,
    };
    for (const headers of [bearer(token), asCookie]) {
      for (const path of [
        "/trpc/me",
        "/trpc/account.list",
        "/trpc/account.exportData",
        "/trpc/widgetToken.list",
        `/trpc/budget.get?input=${month}`,
        `/trpc/stats.month?input=${month}`,
        "/export/operations?format=csv&from=2026-01-01&to=2026-01-31",
      ])
        expect((await app.request(path, { headers })).status, path).toBe(401);
      for (const [path, input] of [
        ["widgetToken.create", undefined],
        ["widgetToken.revoke", { id }],
      ] as const) {
        const res = await app.request(`/trpc/${path}`, {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(superjson.serialize(input)),
        });
        expect(res.status, path).toBe(401);
      }
      const session = await app.request("/api/auth/get-session", { headers });
      expect(await session.json()).toBeNull();
    }
    // Lecture seule : aucune autre méthode, aucune sous-route.
    for (const method of ["POST", "PUT", "PATCH", "DELETE"])
      expect((await app.request(PATH, { method, headers: bearer(token) })).status).toBe(404);
    for (const path of ["/api/widget", `${PATH}/x`, "/api/widget/accounts"])
      expect((await app.request(path, { headers: bearer(token) })).status).toBe(404);
    const rows = await db
      .select()
      .from(schema.widgetToken)
      .where(eq(schema.widgetToken.userId, userId));
    expect(rows).toHaveLength(1);
    expect(rows[0]!.revokedAt).toBeNull();
  });

  it("limite de requêtes : par adresse sans jeton valide, puis par jeton", async () => {
    const { api } = await userWithBudget("300");
    const { token } = await api.widgetToken.create();
    const limited = (ip: () => string) =>
      createApp({
        db,
        auth,
        env,
        rateLimiter: createRateLimiter({
          enabled: true,
          ...DEFAULT_RATE_LIMITS,
          widget: { windowMs: 60_000, max: 3 },
        }),
        remoteAddress: ip,
      });
    // Essais de jetons depuis une même adresse.
    const guessing = limited(() => "192.0.2.1");
    for (let i = 0; i < 3; i++) await expectRefused(await read("faux", guessing));
    const blocked = await read(token, guessing);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(blocked.headers.get("cache-control")).toBe("no-store");
    // Même jeton depuis des adresses différentes.
    let n = 0;
    const roaming = limited(() => `198.51.100.${++n}`);
    for (let i = 0; i < 3; i++) expect((await read(token, roaming)).status).toBe(200);
    expect((await read(token, roaming)).status).toBe(429);
  });

  it("dernière utilisation notée, mais pas réécrite à chaque lecture", async () => {
    const { api } = await userWithBudget("300");
    const { id, token } = await api.widgetToken.create();
    const lastUsed = async () => (await api.widgetToken.list())[0]!.lastUsedAt;
    expect(await lastUsed()).toBeNull();
    await read(token);
    const first = await lastUsed();
    expect(first).toBeInstanceOf(Date);
    await read(token);
    expect(await lastUsed()).toEqual(first);
    await db
      .update(schema.widgetToken)
      .set({ lastUsedAt: new Date(Date.now() - 6 * 60_000) })
      .where(eq(schema.widgetToken.id, id));
    await read(token);
    expect((await lastUsed())!.getTime()).toBeGreaterThanOrEqual(first!.getTime());
  });

  it("plafond de jetons actifs, même avec des créations simultanées", async () => {
    const { api } = await userWithBudget();
    const results = await Promise.allSettled(
      Array.from({ length: MAX_WIDGET_TOKENS + 3 }, () => api.widgetToken.create()),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(MAX_WIDGET_TOKENS);
    const tokens = await api.widgetToken.list();
    expect(tokens).toHaveLength(MAX_WIDGET_TOKENS);
    await api.widgetToken.revoke({ id: tokens[0]!.id });
    await expect(api.widgetToken.create()).resolves.toHaveProperty("token");
  });
});
