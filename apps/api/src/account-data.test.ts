/**
 * RGPD (audit E3) : export des données, suppression complète du compte, purge des données expirées.
 * Nécessite DATABASE_URL vers une base migrée.
 */
import { type Database, count, createDb, eq, inArray, schema } from "@krab/db";
import superjson from "superjson";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadEnv } from "./env";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import { purgeExpiredData } from "./services/account-data";
import { createWidgetToken } from "./services/widget-token";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;
const PASSWORD = "un-mot-de-passe-solide";
const ORIGIN = "http://localhost:3000";

suite("données personnelles", () => {
  const env = loadEnv({
    DATABASE_URL: url,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    BETTER_AUTH_URL: "http://localhost:3001",
    TRUSTED_ORIGINS: ORIGIN,
    NODE_ENV: "test",
  });
  const { db, client } = createDb(env.DATABASE_URL);
  const app = createApp({ db, auth: createAuth(db, env), env });
  afterAll(() => client.end());

  const json = { "Content-Type": "application/json", Origin: ORIGIN };
  const cookieOf = (res: Response) => res.headers.get("set-cookie")!.split(";")[0]!;

  const caller = (database: Database, userId: string) =>
    appRouter.createCaller({
      db: database,
      session: { user: { id: userId, name: "Krab", email: "" } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
    } as unknown as Context);

  /** Utilisateur inscrit par HTTP (identifiants, session) avec des données dans chaque table. */
  async function userWithData() {
    const email = `rgpd-${crypto.randomUUID()}@example.test`;
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email, password: PASSWORD, name: "Krab" }),
    });
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);
    // Deuxième session (autre appareil).
    const again = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: json,
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    expect(again.status).toBe(200);
    const [u] = await db.select().from(schema.user).where(eq(schema.user.email, email));
    const userId = u!.id;
    const api = caller(db, userId);
    const cats = await api.category.list();
    const courses = cats.find((c) => c.name === "Courses")!.id;
    const [inst] = await db
      .insert(schema.institution)
      .values({ userId, name: "Banque" })
      .returning();
    const courant = await api.account.create({
      name: "Courant",
      type: "checking",
      initialBalance: "1000",
      openingDate: "2026-01-01",
      institutionId: inst!.id,
    });
    const livret = await api.account.create({
      name: "Livret",
      type: "savings_regulated",
      openingDate: "2026-01-01",
    });
    await api.paymentMethod.create({ accountId: courant.id, type: "debit_card", name: "CB" });
    await api.goal.create({ name: "Urgence", targetAmount: "3000", accountId: livret.id });
    const projet = await api.project.create({
      name: "Vacances",
      startDate: "2026-01-01",
      expenses: [{ name: "Billets", amount: "800" }],
    });
    const expense = await api.transaction.create({
      type: "expense",
      accountId: courant.id,
      amount: "12,34",
      date: "2026-01-05",
      label: "Courses",
      splits: [
        { amount: "10", categoryId: courses },
        { amount: "2,34", projectId: projet.id },
      ],
    });
    await api.transaction.transfer({
      fromAccountId: courant.id,
      toAccountId: livret.id,
      amount: "100",
      date: "2026-01-06",
    });
    await api.budget.upsertLine({
      month: "2026-01",
      name: "Courses",
      categoryId: courses,
      planned: "300",
    });
    await db.insert(schema.recurringRule).values({
      userId,
      template: { amount: "-1000" },
      rrule: "FREQ=MONTHLY",
      startDate: "2026-01-01",
    });
    const widget = await createWidgetToken(db, userId);
    return { userId, email, cookie, courant, expense, projet, widget };
  }

  /** Nombre de lignes rattachées à l'utilisateur, table par table. */
  async function footprint(userId: string) {
    const byUser = {
      user: schema.user.id,
      session: schema.session.userId,
      authAccount: schema.authAccount.userId,
      institution: schema.institution.userId,
      account: schema.account.userId,
      paymentMethod: schema.paymentMethod.userId,
      category: schema.category.userId,
      project: schema.project.userId,
      recurringRule: schema.recurringRule.userId,
      savingsGoal: schema.savingsGoal.userId,
      transaction: schema.transaction.userId,
      budgetGroup: schema.budgetGroup.userId,
      budgetPeriod: schema.budgetPeriod.userId,
      auditLog: schema.auditLog.userId,
      widgetToken: schema.widgetToken.userId,
    } as const;
    const out: Record<string, number> = {};
    for (const [name, col] of Object.entries(byUser)) {
      const table = schema[name as keyof typeof byUser];
      const [row] = await db.select({ n: count() }).from(table).where(eq(col, userId));
      out[name] = row!.n;
    }
    const [splits] = await db
      .select({ n: count() })
      .from(schema.transactionSplit)
      .where(
        inArray(
          schema.transactionSplit.transactionId,
          db
            .select({ id: schema.transaction.id })
            .from(schema.transaction)
            .where(eq(schema.transaction.userId, userId)),
        ),
      );
    out.transactionSplit = splits!.n;
    return out;
  }

  it("account.exportData : toutes les données, montants en chaînes de centimes, sans secret", async () => {
    const { userId, cookie, expense, widget } = await userWithData();
    const res = await app.request(
      `/trpc/account.exportData?input=${encodeURIComponent(JSON.stringify(superjson.serialize(undefined)))}`,
      { headers: { Cookie: cookie } },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result: { data: Parameters<typeof superjson.deserialize>[0] };
    };
    const data = superjson.deserialize<
      Awaited<ReturnType<ReturnType<typeof caller>["account"]["exportData"]>>
    >(body.result.data);
    expect(data.format).toBe("krab-finance-export");
    expect(data.profile?.id).toBe(userId);
    expect(data.sessions).toHaveLength(2);
    expect(data.credentials).toEqual([expect.objectContaining({ providerId: "credential" })]);
    expect(data.accounts.map((a) => a.currentBalance).sort()).toEqual(["10000", "88766"]);
    const tx = data.transactions.find((t) => t.id === expense.id)!;
    expect(tx.amount).toBe("-1234");
    expect(
      data.transactionSplits
        .filter((s) => s.transactionId === expense.id)
        .map((s) => s.amount)
        .sort(),
    ).toEqual(["-1000", "-234"]);
    expect(data.transactions).toHaveLength(3);
    expect(data.budgetLines[0]?.planned).toBe("30000");
    expect(data.projects[0]?.name).toBe("Vacances");
    expect(data.projectCategories).toHaveLength(1);
    expect(data.projectCategories[0]?.planned).toBe("80000");
    expect(data.paymentMethods).toHaveLength(1);
    expect(data.institutions).toHaveLength(1);
    expect(data.recurringRules).toHaveLength(1);
    expect(data.savingsGoals).toEqual([
      expect.objectContaining({ name: "Urgence", targetAmount: "300000" }),
    ]);
    expect(data.widgetTokens).toHaveLength(1);
    const raw = JSON.stringify(data);
    expect(raw).not.toContain(widget.token);
    expect(raw).not.toMatch(/tokenHash/);
    expect(raw).not.toMatch(/"(token|password|accessToken|refreshToken)"/);
    expect(typeof data.exportedAt).toBe("string");
  });

  it("suppression du compte : mot de passe exigé, tout est effacé, l'autre utilisateur intact", async () => {
    const alice = await userWithData();
    const bob = await userWithData();
    const bobBefore = await footprint(bob.userId);
    const aliceBefore = await footprint(alice.userId);
    for (const [table, n] of Object.entries(aliceBefore)) {
      if (table !== "budgetGroup") expect(n, table).toBeGreaterThan(0);
    }

    const del = (body: unknown, cookie = alice.cookie) =>
      app.request("/api/auth/delete-user", {
        method: "POST",
        headers: { ...json, Cookie: cookie },
        body: JSON.stringify(body),
      });
    // Session récente mais sans mot de passe : refusé.
    expect((await del({})).status).toBe(400);
    expect((await del({ password: "" })).status).toBe(400);
    expect((await del({ password: "mauvais-mot-de-passe" })).status).toBe(400);
    expect((await footprint(alice.userId)).user).toBe(1);
    // Bob ne peut pas supprimer Alice : il ne supprime que lui-même, et il faut son mot de passe.
    expect((await del({ password: PASSWORD }, "x=y")).status).toBe(401);

    const ok = await del({ password: PASSWORD });
    expect(ok.status).toBe(200);
    const after = await footprint(alice.userId);
    expect(
      Object.values(after).every((n) => n === 0),
      JSON.stringify(after),
    ).toBe(true);
    const [pc] = await db
      .select({ n: count() })
      .from(schema.projectCategory)
      .where(eq(schema.projectCategory.projectId, alice.projet.id));
    expect(pc!.n).toBe(0);
    // La session d'Alice ne sert plus à rien.
    const me = await app.request("/trpc/me", { headers: { Cookie: alice.cookie } });
    expect(me.status).toBe(401);

    expect(await footprint(bob.userId)).toEqual(bobBefore);
    const [bobAccount] = await db
      .select({ balance: schema.account.currentBalance })
      .from(schema.account)
      .where(eq(schema.account.id, bob.courant.id));
    expect(bobAccount!.balance).toBe(88_766n);
  });

  it("une suppression physique isolée d'un compte ou d'une catégorie utilisés est refusée", async () => {
    const u = await userWithData();
    const before = await footprint(u.userId);
    // Le compte porte des transactions : NO ACTION refuse la suppression au lieu de les effacer.
    await expect(
      db.delete(schema.account).where(eq(schema.account.id, u.courant.id)),
    ).rejects.toThrow();
    const [split] = await db
      .select({ categoryId: schema.transactionSplit.categoryId })
      .from(schema.transactionSplit)
      .where(eq(schema.transactionSplit.transactionId, u.expense.id));
    await expect(
      db.delete(schema.category).where(eq(schema.category.id, split!.categoryId!)),
    ).rejects.toThrow();
    expect(await footprint(u.userId)).toEqual(before);
  });

  it("purge : sessions expirées, audit > 12 mois, suppressions logiques > 30 jours", async () => {
    const u = await userWithData();
    const api = caller(db, u.userId);
    const now = new Date("2027-06-15T12:00:00Z");
    const day = 86_400_000;
    const old = await api.transaction.create({
      type: "expense",
      accountId: u.courant.id,
      amount: "5",
      date: "2026-01-07",
      label: "Ancienne",
    });
    const recent = await api.transaction.create({
      type: "expense",
      accountId: u.courant.id,
      amount: "6",
      date: "2026-01-08",
      label: "Récente",
    });
    await api.transaction.delete({ id: old.id });
    await api.transaction.delete({ id: recent.id });
    await db
      .update(schema.transaction)
      .set({ deletedAt: new Date(now.getTime() - 31 * day) })
      .where(eq(schema.transaction.id, old.id));
    await db
      .update(schema.transaction)
      .set({ deletedAt: new Date(now.getTime() - 29 * day) })
      .where(eq(schema.transaction.id, recent.id));
    const sessions = await db
      .select({ id: schema.session.id })
      .from(schema.session)
      .where(eq(schema.session.userId, u.userId));
    await db
      .update(schema.session)
      .set({ expiresAt: new Date(now.getTime() - day) })
      .where(eq(schema.session.id, sessions[0]!.id));
    await db
      .update(schema.session)
      .set({ expiresAt: new Date(now.getTime() + day) })
      .where(eq(schema.session.id, sessions[1]!.id));
    const [oldAudit] = await db
      .insert(schema.auditLog)
      .values({
        userId: u.userId,
        entity: "transaction",
        entityId: old.id,
        action: "test",
        at: new Date("2026-06-14T12:00:00Z"),
      })
      .returning();
    const [keptAudit] = await db
      .insert(schema.auditLog)
      .values({
        userId: u.userId,
        entity: "transaction",
        entityId: old.id,
        action: "test",
        at: new Date("2026-06-16T12:00:00Z"),
      })
      .returning();
    const [balanceBefore] = await db
      .select({ b: schema.account.currentBalance })
      .from(schema.account)
      .where(eq(schema.account.id, u.courant.id));

    // Jetons de widget : révoqué depuis 31 jours (purgé) et depuis 29 jours (conservé).
    const keptWidget = await createWidgetToken(db, u.userId, now);
    for (const [id, days] of [
      [u.widget.id, 31],
      [keptWidget.id, 29],
    ] as const)
      await db
        .update(schema.widgetToken)
        .set({ revokedAt: new Date(now.getTime() - days * day), expiresAt: now })
        .where(eq(schema.widgetToken.id, id));

    const result = await purgeExpiredData(db, now);
    const widgetIds = await db
      .select({ id: schema.widgetToken.id })
      .from(schema.widgetToken)
      .where(eq(schema.widgetToken.userId, u.userId));
    expect(widgetIds).toEqual([{ id: keptWidget.id }]);
    expect(result.transactions).toBeGreaterThanOrEqual(1);
    expect(result.sessions).toBeGreaterThanOrEqual(1);
    expect(result.auditLog).toBeGreaterThanOrEqual(1);

    const txIds = (
      await db
        .select({ id: schema.transaction.id })
        .from(schema.transaction)
        .where(inArray(schema.transaction.id, [old.id, recent.id]))
    ).map((r) => r.id);
    expect(txIds).toEqual([recent.id]);
    const [orphanSplits] = await db
      .select({ n: count() })
      .from(schema.transactionSplit)
      .where(eq(schema.transactionSplit.transactionId, old.id));
    expect(orphanSplits!.n).toBe(0);
    const sessionIds = (
      await db
        .select({ id: schema.session.id })
        .from(schema.session)
        .where(eq(schema.session.userId, u.userId))
    ).map((r) => r.id);
    expect(sessionIds).toEqual([sessions[1]!.id]);
    const auditIds = (
      await db
        .select({ id: schema.auditLog.id })
        .from(schema.auditLog)
        .where(inArray(schema.auditLog.id, [oldAudit!.id, keptAudit!.id]))
    ).map((r) => r.id);
    expect(auditIds).toEqual([keptAudit!.id]);
    const [balanceAfter] = await db
      .select({ b: schema.account.currentBalance })
      .from(schema.account)
      .where(eq(schema.account.id, u.courant.id));
    expect(balanceAfter!.b).toBe(balanceBefore!.b);
  });
});
