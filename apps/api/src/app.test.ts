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

  async function signUp() {
    const email = `krab-${crypto.randomUUID()}@example.test`;
    const res = await app.request("/api/auth/sign-up/email", {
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
});
