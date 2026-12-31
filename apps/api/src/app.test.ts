/**
 * Tests d'intégration API : inscription, session, comptes, isolation entre utilisateurs.
 * Nécessite DATABASE_URL vers une base migrée.
 */
import { createDb, eq, schema } from "@krab/db";
import superjson from "superjson";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_BATCH_SIZE, MAX_BODY_BYTES, createApp } from "./app";
import { createAuth } from "./auth";
import { type Env, loadEnv } from "./env";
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
          login: { windowMs: 60_000, max: 10 },
          export: { windowMs: 60_000, max: 10 },
          widget: { windowMs: 60_000, max: 10 },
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

  describe("C1 : identification du client par Better Auth (production)", () => {
    const prodEnv: Env = { ...env, NODE_ENV: "production" };
    const prodApp = (overrides: Partial<Env> = {}) => {
      const e = { ...prodEnv, ...overrides };
      return createApp({
        db,
        env: e,
        auth: createAuth(db, e),
        rateLimiter: createRateLimiter(rateLimitConfigFor("production")),
      });
    };
    /** Bindings @hono/node-server : adresse de la connexion TCP vue par getConnInfo. */
    const conn = (ip: string) => ({ incoming: { socket: { remoteAddress: ip } } });
    const signIn = (
      target: ReturnType<typeof createApp>,
      ip: string,
      email: string,
      extra: Record<string, string> = {},
    ) =>
      target.request(
        "/api/auth/sign-in/email",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
            ...extra,
          },
          body: JSON.stringify({ email, password: "mauvais-mot-de-passe" }),
        },
        conn(ip),
      );
    const email = () => `c1-${crypto.randomUUID()}@example.test`;

    it("un X-Forwarded-For (ou en-tête interne) falsifié ne contourne pas la limite par IP", async () => {
      const target = prodApp();
      for (let i = 1; i <= 5; i++) {
        const res = await signIn(target, "198.51.100.7", email(), {
          "X-Forwarded-For": `203.0.113.${i}`,
          "X-Krab-Client-Ip": `192.0.2.${i}`,
        });
        expect(res.status).toBe(401);
      }
      const sixth = await signIn(target, "198.51.100.7", email(), {
        "X-Forwarded-For": "203.0.113.200",
      });
      expect(sixth.status).toBe(429);
      // Un autre client ne partage pas le compteur.
      expect((await signIn(target, "198.51.100.8", email())).status).toBe(401);
    });

    it("derrière un proxy de confiance : client réel à droite de la chaîne, compteurs distincts", async () => {
      const target = prodApp({ TRUSTED_PROXIES: ["10.0.0.1"] });
      for (let i = 1; i <= 5; i++) {
        const res = await signIn(target, "10.0.0.1", email(), {
          "X-Forwarded-For": `203.0.113.${i}, 198.51.100.20`,
        });
        expect(res.status).toBe(401);
      }
      const sixth = await signIn(target, "10.0.0.1", email(), {
        "X-Forwarded-For": "203.0.113.99, 198.51.100.20",
      });
      expect(sixth.status).toBe(429);
      const other = await signIn(target, "10.0.0.1", email(), {
        "X-Forwarded-For": "198.51.100.21",
      });
      expect(other.status).toBe(401);
    });

    it("limite aussi les tentatives par email, quelle que soit l'adresse", async () => {
      const target = prodApp();
      const victim = email();
      for (let i = 1; i <= 10; i++)
        expect((await signIn(target, `198.51.100.${100 + i}`, victim.toUpperCase())).status).toBe(
          401,
        );
      const blocked = await signIn(target, "198.51.100.150", ` ${victim} `);
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect((await signIn(target, "198.51.100.151", email())).status).toBe(401);
    });

    it("la session enregistre l'adresse TCP, pas l'en-tête du client", async () => {
      const target = prodApp();
      const address = email();
      const res = await target.request(
        "/api/auth/sign-up/email",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
            "X-Forwarded-For": "203.0.113.66",
          },
          body: JSON.stringify({ email: address, password: "un-mot-de-passe-solide", name: "K" }),
        },
        conn("198.51.100.42"),
      );
      expect(res.status).toBe(200);
      const rows = await db
        .select({ ip: schema.session.ipAddress })
        .from(schema.session)
        .innerJoin(schema.user, eq(schema.user.id, schema.session.userId))
        .where(eq(schema.user.email, address));
      expect(rows).toEqual([{ ip: "198.51.100.42" }]);
    });
  });

  describe("E1 : tailles maximales", () => {
    const big = "x".repeat(MAX_BODY_BYTES + 1);

    it("refuse un corps trop volumineux sur /trpc et /api/auth (413)", async () => {
      const { cookie } = await signUp();
      const trpc = await app.request("/trpc/account.create", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ json: { name: big } }),
      });
      expect(trpc.status).toBe(413);
      const authRes = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email: "a@example.test", password: "x", name: big }),
      });
      expect(authRes.status).toBe(413);
    });

    it("refuse un lot tRPC trop long", async () => {
      const { cookie } = await signUp();
      const batch = (n: number) =>
        app.request(
          `/trpc/${Array(n).fill("me").join(",")}?batch=1&input=${encodeURIComponent("{}")}`,
          { headers: { Cookie: cookie } },
        );
      expect((await batch(MAX_BATCH_SIZE)).status).toBe(200);
      expect((await batch(MAX_BATCH_SIZE + 1)).status).toBe(400);
    });

    it("refuse un nom trop long à l'inscription et un montant hors bornes", async () => {
      const res = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({
          email: `krab-${crypto.randomUUID()}@example.test`,
          password: "un-mot-de-passe-solide",
          name: "n".repeat(81),
        }),
      });
      expect(res.status).toBe(400);
      const { cookie } = await signUp();
      const account = { name: "C", type: "checking", openingDate: "2026-01-01" };
      for (const initialBalance of ["1".repeat(33), "1 000 000 000"])
        expect(
          (await call(cookie, "account.create", { ...account, initialBalance }, true)).status,
        ).toBe(400);
    });
  });
});
