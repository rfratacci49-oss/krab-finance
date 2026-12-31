/**
 * Export Excel / CSV sur une vraie base PostgreSQL : une ligne par ventilation sans double comptage,
 * transferts sur leurs deux comptes, échéances prévues exclues, filtre par compte, isolation,
 * authentification et validation de la route HTTP. Nécessite DATABASE_URL (base migrée).
 */
import { inflateRawSync } from "node:zlib";
import { createDb, createDefaultCategories, schema } from "@krab/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadEnv } from "./env";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import { ExportTooLargeError, buildExport } from "./services/export";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

/** Lignes du CSV (sans BOM ni ligne vide finale), découpées sur « ; » (aucun champ n'en contient ici). */
const csvRows = (body: string) =>
  body
    .replace(/^\uFEFF/, "")
    .split("\r\n")
    .filter(Boolean)
    .map((l) => l.split(";"));

/** Contenu texte des parties d'une archive ZIP (répertoire central). */
function unzipText(buf: Buffer) {
  const parts = new Map<string, string>();
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString();
    const start = local + 30 + buf.readUInt16LE(local + 26);
    parts.set(name, inflateRawSync(buf.subarray(start, start + size)).toString());
    p += 46 + nameLen;
  }
  return parts;
}

const cents = (decimal: string) => BigInt(decimal.replace(",", "").replace(/^(-?)0+(?=\d)/, "$1"));

suite("export Excel / CSV", () => {
  const env = loadEnv({
    DATABASE_URL: url,
    BETTER_AUTH_SECRET: "test-secret-test-secret-test-secret-123",
    BETTER_AUTH_URL: "http://localhost:3001",
    TRUSTED_ORIGINS: "http://localhost:3000",
    NODE_ENV: "test",
  });
  const { db, client } = createDb(env.DATABASE_URL);
  afterAll(() => client.end());

  async function newUser() {
    const id = `export-${crypto.randomUUID()}`;
    await db.insert(schema.user).values({ id, name: "Krab", email: `${id}@example.test` });
    await createDefaultCategories(db, id);
    const api = appRouter.createCaller({
      db,
      session: { user: { id, name: "Krab", email: "" } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
      today: () => "2026-12-18",
    } as unknown as Context);
    const categories = await api.category.list();
    const cat = (name: string) => {
      const found = categories.find((c) => c.name === name);
      if (!found) throw new Error(`catégorie ${name}`);
      return found.id;
    };
    const courant = (
      await api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "1000",
        openingDate: "2025-12-01",
        isDefault: true,
      })
    ).id;
    const livret = (
      await api.account.create({
        name: "Livret A",
        type: "savings_regulated",
        openingDate: "2025-12-01",
      })
    ).id;
    return { id, api, cat, courant, livret };
  }

  let u: Awaited<ReturnType<typeof newUser>>;
  beforeAll(async () => {
    u = await newUser();
    const base = { accountId: u.courant, date: "2026-01-05" } as const;
    await u.api.transaction.create({
      ...base,
      type: "income",
      amount: "1250",
      label: "Salaire",
      categoryId: u.cat("Salaire"),
    });
    await u.api.transaction.create({
      ...base,
      date: "2026-01-10",
      type: "expense",
      amount: "60",
      label: "Supermarché",
      payee: "=cmd|' /C calc'!A0",
      splits: [
        { amount: "40", categoryId: u.cat("Courses") },
        { amount: "20", categoryId: u.cat("Loisirs") },
      ],
    });
    await u.api.transaction.transfer({
      fromAccountId: u.courant,
      toAccountId: u.livret,
      amount: "300",
      date: "2026-01-15",
    });
    // Hors période.
    await u.api.transaction.create({
      ...base,
      date: "2026-02-01",
      type: "expense",
      amount: "540",
      label: "Loyer",
      categoryId: u.cat("Loyer"),
    });
    // Échéance prévue (non validée) : jamais exportée.
    await db.transaction(async (tx) => {
      const [planned] = await tx
        .insert(schema.transaction)
        .values({
          userId: u.id,
          accountId: u.courant,
          type: "expense",
          amount: -9900n,
          date: "2026-01-20",
          label: "Prévue",
          status: "planned",
        })
        .returning({ id: schema.transaction.id });
      await tx
        .insert(schema.transactionSplit)
        .values({ transactionId: planned!.id, amount: -9900n, categoryId: u.cat("Loyer") });
    });
  });

  const january = { from: "2026-01-01", to: "2026-01-31" } as const;

  it("CSV : une ligne par ventilation, transfert sur ses deux comptes, prévue exclue", async () => {
    const file = await buildExport(db, u.id, { format: "csv", ...january });
    expect(file.filename).toBe("krab-finance-operations-2026-01-01-au-2026-01-31.csv");
    const [header, ...rows] = csvRows(file.body as string);
    expect(header!.slice(0, 9)).toEqual([
      "Date",
      "Compte",
      "Type",
      "Libellé",
      "Bénéficiaire",
      "Catégorie",
      "Sous-catégorie",
      "Projet",
      "Montant",
    ]);
    const summary = rows.map((r) => [r[0], r[1], r[2], r[3], r[8], r[10]]);
    expect(summary).toEqual([
      ["05/01/2026", "Courant", "Revenu", "Salaire", "1250,00", ""],
      ["10/01/2026", "Courant", "Dépense", "Supermarché", "-40,00", ""],
      ["10/01/2026", "Courant", "Dépense", "Supermarché", "-20,00", ""],
      ["15/01/2026", "Courant", "Transfert", "Virement interne", "-300,00", "Livret A"],
      ["15/01/2026", "Livret A", "Transfert", "Virement interne", "300,00", "Courant"],
    ]);
    // Sans double comptage : dépenses = 60 €, revenus = 1 250 €, transferts neutres.
    const total = (type: string) =>
      rows.filter((r) => r[2] === type).reduce((s, r) => s + cents(r[8]!), 0n);
    expect(total("Dépense")).toBe(-6000n);
    expect(total("Revenu")).toBe(125000n);
    expect(total("Transfert")).toBe(0n);
    // Injection de formule neutralisée.
    expect(rows[1]![4]).toBe("'=cmd|' /C calc'!A0");
  });

  it("filtre par compte : le livret ne voit que l'entrée du transfert", async () => {
    const file = await buildExport(db, u.id, { format: "csv", ...january, accountId: u.livret });
    const [, ...rows] = csvRows(file.body as string);
    expect(rows.map((r) => [r[1], r[8], r[10]])).toEqual([["Livret A", "300,00", "Courant"]]);
  });

  it("isolation : le compte d'un autre utilisateur est introuvable, et ses données absentes", async () => {
    const other = await newUser();
    await expect(
      buildExport(db, other.id, { format: "csv", ...january, accountId: u.livret }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const file = await buildExport(db, other.id, { format: "csv", ...january });
    expect(csvRows(file.body as string)).toHaveLength(1);
  });

  it("Excel : trois onglets, synthèse identique aux statistiques", async () => {
    const file = await buildExport(db, u.id, { format: "xlsx", ...january });
    expect(file.contentType).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const buf = file.body as Buffer;
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    // Onglet « Synthèse mensuelle » (sheet2) : revenus 1 250, dépenses 60, épargne 300.
    const sheets = unzipText(buf);
    expect(sheets.get("xl/workbook.xml")).toContain('name="Synthèse mensuelle"');
    const summary = sheets.get("xl/worksheets/sheet2.xml")!;
    expect(summary).toContain('<c r="B2" s="3"><v>1250.00</v></c>');
    expect(summary).toContain('<c r="C2" s="3"><v>60.00</v></c>');
    expect(summary).toContain('<c r="D2" s="3"><v>1190.00</v></c>');
    expect(summary).toContain('<c r="E2" s="3"><v>300.00</v></c>');
    const accounts = sheets.get("xl/worksheets/sheet3.xml")!;
    expect(accounts).toContain(">Livret A<");
  });

  it("borne le nombre de lignes, ventilations comprises", async () => {
    // Courant en janvier : 3 opérations, 3 ventilations (Supermarché en deux), 4 lignes (la sortie
    // du transfert n'a pas de ventilation).
    const f = { format: "csv", ...january, accountId: u.courant } as const;
    const tooLarge = (maxRows: number) =>
      expect(buildExport(db, u.id, f, { maxRows })).rejects.toBeInstanceOf(ExportTooLargeError);
    await tooLarge(2); // ventilations comptées avant chargement
    await tooLarge(3); // lignes produites
    await expect(buildExport(db, u.id, f, { maxRows: 4 })).resolves.toBeDefined();
  });

  it("exclut les supprimées ; remboursement et ajustement sur une ligne ; contrepartie hors période", async () => {
    const v = await newUser();
    const gone = await v.api.transaction.create({
      accountId: v.courant,
      date: "2026-03-02",
      type: "expense",
      amount: "15",
      label: "Supprimée",
      categoryId: v.cat("Courses"),
    });
    await v.api.transaction.delete({ id: gone.id });
    await v.api.transaction.create({
      accountId: v.courant,
      date: "2026-03-03",
      type: "refund",
      amount: "8",
      label: "Retour colis",
      categoryId: v.cat("Courses"),
    });
    await v.api.transaction.adjustBalance({
      accountId: v.courant,
      date: "2026-03-04",
      targetBalance: "900",
    });
    await v.api.transaction.transfer({
      fromAccountId: v.courant,
      toAccountId: v.livret,
      amount: "50",
      date: "2026-03-31",
    });
    const file = await buildExport(db, v.id, {
      format: "csv",
      from: "2026-03-03",
      to: "2026-03-31",
      accountId: v.livret,
    });
    const [, ...livret] = csvRows(file.body as string);
    expect(livret.map((r) => [r[2], r[8], r[10]])).toEqual([["Transfert", "50,00", "Courant"]]);
    const all = await buildExport(db, v.id, {
      format: "csv",
      from: "2026-03-01",
      to: "2026-03-31",
    });
    const [, ...rows] = csvRows(all.body as string);
    expect(rows.map((r) => r[3])).not.toContain("Supprimée");
    expect(rows.map((r) => [r[2], r[5]])).toEqual(
      expect.arrayContaining([
        ["Remboursement", "Courses"],
        ["Ajustement de solde", ""],
      ]),
    );
    expect(rows.filter((r) => r[2] === "Ajustement de solde")).toHaveLength(1);
  });

  it("Excel limité à un compte : pas de synthèse globale, onglet Comptes réduit", async () => {
    const file = await buildExport(db, u.id, { format: "xlsx", ...january, accountId: u.livret });
    const parts = unzipText(file.body as Buffer);
    expect(parts.get("xl/workbook.xml")).not.toContain("Synthèse");
    const accounts = parts.get("xl/worksheets/sheet2.xml")!;
    expect(accounts).toContain(">Livret A<");
    expect(accounts).not.toContain(">Courant<");
  });

  describe("route HTTP", () => {
    const app = createApp({ db, auth: createAuth(db, env), env });

    async function signUp() {
      const email = `krab-${crypto.randomUUID()}@example.test`;
      const res = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost:3000" },
        body: JSON.stringify({ email, password: "un-mot-de-passe-solide", name: "Krab" }),
      });
      return res.headers.get("set-cookie")!.split(";")[0]!;
    }

    it("refuse une navigation (lien ou formulaire d'un site tiers)", async () => {
      const res = await app.request("/export/operations?format=csv&from=2026-01-01&to=2026-01-31", {
        headers: { "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "cross-site" },
      });
      expect(res.status).toBe(403);
    });

    it("refuse sans session", async () => {
      const res = await app.request("/export/operations?format=csv&from=2026-01-01&to=2026-01-31");
      expect(res.status).toBe(401);
    });

    it("valide les paramètres", async () => {
      const cookie = await signUp();
      const get = (q: string) =>
        app.request(`/export/operations?${q}`, { headers: { Cookie: cookie } });
      expect((await get("format=pdf&from=2026-01-01&to=2026-01-31")).status).toBe(400);
      expect((await get("format=csv&from=2026-02-01&to=2026-01-31")).status).toBe(400);
      expect((await get("format=csv&from=2000-01-01&to=2026-01-31")).status).toBe(400);
      expect(
        (await get(`format=csv&from=2026-01-01&to=2026-01-31&accountId=${u.livret}`)).status,
      ).toBe(404);
    });

    it("renvoie le fichier en pièce jointe, non mis en cache", async () => {
      const cookie = await signUp();
      const res = await app.request(
        "/export/operations?format=xlsx&from=2026-01-01&to=2026-01-31",
        {
          headers: { Cookie: cookie },
        },
      );
      expect(res.status).toBe(200);
      expect(res.headers.get("content-disposition")).toBe(
        'attachment; filename="krab-finance-operations-2026-01-01-au-2026-01-31.xlsx"',
      );
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(
        Buffer.from(await res.arrayBuffer())
          .subarray(0, 2)
          .toString(),
      ).toBe("PK");
    });

    it("limite le débit des exports", async () => {
      const limited = createApp({
        db,
        auth: createAuth(db, env),
        env,
        rateLimiter: createRateLimiter({
          enabled: true,
          query: { windowMs: 60_000, max: 100 },
          mutation: { windowMs: 60_000, max: 100 },
          login: { windowMs: 60_000, max: 100 },
          export: { windowMs: 60_000, max: 1 },
          widget: { windowMs: 60_000, max: 100 },
        }),
      });
      const cookie = await signUp();
      const q = "/export/operations?format=csv&from=2026-01-01&to=2026-01-31";
      expect((await limited.request(q, { headers: { Cookie: cookie } })).status).toBe(200);
      expect((await limited.request(q, { headers: { Cookie: cookie } })).status).toBe(429);
    });
  });
});
