/**
 * Tests d'intégration API : inscription, session, comptes, isolation entre utilisateurs.
 * Nécessite DATABASE_URL vers une base migrée.
 */
import { createDb, schema } from "@krab/db";
import superjson from "superjson";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadEnv } from "./env";
import { RATE_LIMIT_MESSAGE, createRateLimiter, rateLimitConfigFor } from "./rate-limit";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("API", () => {
  const env = loadEnv({
    DATABASE_URL: url,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    BETTER_AUTH_URL: "http://localhost:3001",
    TRUSTED_ORIGINS: "http://localhost:3000",
    NODE_ENV: "test",
  });
  const { db, client } = createDb(env.DATABASE_URL);
  const app = createApp({ db, auth: createAuth(db, env), env });

  afterAll(() => client.end());

  async function signUp(target = app) {
    const email = `krab-${crypto.randomUUID()}@example.test`;
    const res = await target.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
      body: JSON.stringify({ email, password: "un-mot-de-passe-solide", name: "Krab" }),
    });
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie")!.split(";")[0]!;
    return { cookie };
  }

  const call = async (cookie: string | null, path: string, input?: unknown, mutation = false) => {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cookie) headers.Cookie = cookie;
    const encoded = encodeURIComponent(JSON.stringify(superjson.serialize(input)));
    const res = mutation
      ? await app.request(`/trpc/${path}`, {
          method: "POST",
          headers,
          body: JSON.stringify(superjson.serialize(input)),
        })
      : await app.request(`/trpc/${path}?input=${encoded}`, { headers });
    const body = (await res.json()) as {
      result?: { data: Parameters<typeof superjson.deserialize>[0] };
      error?: unknown;
    };
    return {
      status: res.status,
      data: body.result ? superjson.deserialize(body.result.data) : undefined,
    };
  };

  it("health répond", async () => {
    expect((await app.request("/health")).status).toBe(200);
  });

  it("refuse l'accès sans session", async () => {
    expect((await call(null, "account.list")).status).toBe(401);
  });

  it("crée les catégories par défaut à l'inscription", async () => {
    const { cookie } = await signUp();
    const { data } = await call(cookie, "category.list");
    expect((data as { name: string }[]).map((c) => c.name)).toContain("Courses");
  });

  it("crée un compte en centimes exacts et calcule le patrimoine", async () => {
    const { cookie } = await signUp();
    const created = await call(
      cookie,
      "account.create",
      {
        name: "Livret A",
        type: "savings_regulated",
        initialBalance: "1 234,56",
        openingDate: "2026-01-01",
      },
      true,
    );
    expect(created.status).toBe(200);
    expect((created.data as { currentBalance: bigint }).currentBalance).toBe(123456n);
    const nw = await call(cookie, "account.netWorth");
    expect((nw.data as { total: bigint }).total).toBe(123456n);
  });

  it("isole les données entre utilisateurs", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const created = await call(
      alice.cookie,
      "account.create",
      { name: "Secret", type: "checking", openingDate: "2026-01-01" },
      true,
    );
    const id = (created.data as { id: string }).id;
    const bobList = await call(bob.cookie, "account.list");
    expect(bobList.data).toEqual([]);
    const bobArchive = await call(bob.cookie, "account.archive", { id }, true);
    expect(bobArchive.status).toBe(404);
  });

  it("refuse de rattacher un compte à la banque d'un autre utilisateur", async () => {
    const alice = await signUp();
    const bob = await signUp();
    const [inst] = await db
      .insert(schema.institution)
      .values({
        userId: ((await call(alice.cookie, "me")).data as { id: string }).id,
        name: "Banque d'Alice",
      })
      .returning();
    const res = await call(
      bob.cookie,
      "account.create",
      { name: "Compte", type: "checking", openingDate: "2026-01-01", institutionId: inst!.id },
      true,
    );
    expect(res.status).toBe(404);
  });

  it("la limitation de débit est désactivée en test et en développement, active en production", () => {
    expect(rateLimitConfigFor("test").enabled).toBe(false);
    expect(rateLimitConfigFor("development").enabled).toBe(false);
    expect(rateLimitConfigFor("production").enabled).toBe(true);
  });

  describe("limitation de débit /trpc", () => {
    const limited = () =>
      createApp({
        db,
        auth: createAuth(db, env),
        env,
        rateLimiter: createRateLimiter({
          enabled: true,
          query: { windowMs: 60_000, max: 3 },
          mutation: { windowMs: 60_000, max: 1 },
        }),
      });
    const query = (target: ReturnType<typeof createApp>, cookie: string | null, path: string) =>
      target.request(`/trpc/${path}`, { headers: cookie ? { Cookie: cookie } : {} });
    const mutate = (
      target: ReturnType<typeof createApp>,
      cookie: string,
      path: string,
      input: unknown,
    ) =>
      target.request(`/trpc/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify(superjson.serialize(input)),
      });
    const errorMessage = async (res: Response) =>
      ((await res.json()) as { error: { json: { message: string } } }).error.json.message;

    it("par utilisateur : 429 en français au-delà du quota, sans toucher un autre utilisateur", async () => {
      const target = limited();
      const alice = await signUp(target);
      const bob = await signUp(target);
      for (let i = 0; i < 3; i++)
        expect((await query(target, alice.cookie, "me")).status).toBe(200);
      const res = await query(target, alice.cookie, "me");
      expect(res.status).toBe(429);
      expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect(await errorMessage(res)).toBe(RATE_LIMIT_MESSAGE);
      expect((await query(target, bob.cookie, "me")).status).toBe(200);
    });

    it("mutations plus strictes, avec un compteur distinct des lectures", async () => {
      const target = limited();
      const { cookie } = await signUp(target);
      const account = { name: "C", type: "checking", openingDate: "2026-01-01" };
      expect((await mutate(target, cookie, "account.create", account)).status).toBe(200);
      const second = await mutate(target, cookie, "account.create", account);
      expect(second.status).toBe(429);
      expect(await errorMessage(second)).toBe(RATE_LIMIT_MESSAGE);
      expect((await query(target, cookie, "account.list")).status).toBe(200);
    });

    it("chaque appel d'un lot compte", async () => {
      const target = limited();
      const { cookie } = await signUp(target);
      const batch = await target.request(
        `/trpc/me,me,me,me?batch=1&input=${encodeURIComponent("{}")}`,
        {
          headers: { Cookie: cookie },
        },
      );
      const results = (await batch.json()) as { error?: { json: { code: number } } }[];
      expect(results).toHaveLength(4);
      expect(results.filter((r) => r.error).length).toBe(1);
    });

    it("sans session : limité par adresse (les 401 comptent aussi)", async () => {
      const target = limited();
      for (let i = 0; i < 3; i++)
        expect((await query(target, null, "account.list")).status).toBe(401);
      expect((await query(target, null, "health")).status).toBe(429);
    });
  });
});
