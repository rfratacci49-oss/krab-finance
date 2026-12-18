/**
 * Import de relevés sur une vraie base PostgreSQL : statuts de l'aperçu (déjà importée, échéance,
 * doublon, nouvelle), catégories proposées, import idempotent, transfert sans double comptage,
 * validation d'une échéance, isolation. Nécessite DATABASE_URL (base migrée).
 */
import { createHash } from "node:crypto";
import { and, createDb, createDefaultCategories, eq, schema } from "@krab/db";
import { importKeys as rawKeys } from "@krab/domain";
import { afterAll, describe, expect, it } from "vitest";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;
const TODAY = "2026-12-18";

/** Comme le client Web : clé d'import (`importKeys`) → empreinte SHA-256 hexadécimale. */
const importKeys = (rows: Parameters<typeof rawKeys>[0]) =>
  rawKeys(rows).map((k) => createHash("sha256").update(k).digest("hex"));
const keyed = <T extends { date: string; amount: bigint; label: string }>(rows: T[]) => {
  const keys = importKeys(rows);
  return rows.map((r, i) => ({ ...r, key: keys[i]! }));
};

suite("import de relevés", () => {
  const { db, client } = createDb(url);
  afterAll(() => client.end());

  async function newUser() {
    const id = `import-${crypto.randomUUID()}`;
    await db.insert(schema.user).values({ id, name: "Krab", email: `${id}@example.test` });
    await createDefaultCategories(db, id);
    const api = appRouter.createCaller({
      db,
      session: { user: { id, name: "Krab", email: "" } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
      today: () => TODAY,
    } as unknown as Context);
    const categories = await api.category.list();
    const cat = (name: string) => categories.find((c) => c.name === name)!.id;
    const courant = (
      await api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "1000",
        openingDate: "2025-01-01",
        isDefault: true,
      })
    ).id;
    const livret = (
      await api.account.create({
        name: "Livret A",
        type: "savings_regulated",
        openingDate: "2025-01-01",
      })
    ).id;
    return { id, api, cat, courant, livret };
  }

  const statement = [
    { date: "2026-11-03", amount: -1250n, label: "CB LIBRAIRIE 02/11" },
    { date: "2026-11-04", amount: -4520n, label: "CB CARREFOUR 03/11 CARTE 4589" },
    { date: "2026-11-05", amount: 210000n, label: "VIR SALAIRE ACME" },
    { date: "2026-11-06", amount: -30000n, label: "VIR LIVRET A" },
    { date: "2026-11-06", amount: -250n, label: "CB CAFE" },
    { date: "2026-11-06", amount: -250n, label: "CB CAFE" },
  ];
  const withKeys = () => {
    const keys = importKeys(statement);
    return statement.map((r, i) => ({ ...r, key: keys[i]! }));
  };

  it("aperçu, import, réimport idempotent, sans double comptage", async () => {
    const u = await newUser();
    // Saisie à la main (doublon attendu) et historique de catégorie pour Carrefour.
    await u.api.transaction.create({
      accountId: u.courant,
      date: "2026-11-02",
      type: "expense",
      amount: "12,50",
      label: "Librairie",
      categoryId: u.cat("Loisirs"),
    });
    await u.api.transaction.create({
      accountId: u.courant,
      date: "2026-10-04",
      type: "expense",
      amount: "30",
      label: "CB CARREFOUR 03/10 CARTE 4589",
      categoryId: u.cat("Courses"),
    });
    const rows = withKeys();
    const preview = await u.api.bankImport.preview({ accountId: u.courant, rows });
    expect(preview.map((p) => p.status)).toEqual(["duplicate", "new", "new", "new", "new", "new"]);
    expect(preview[0]!.match).toMatchObject({ label: "Librairie", amount: -1250n });
    expect(preview[1]).toMatchObject({
      suggestedKind: "expense",
      suggestedCategoryId: u.cat("Courses"),
    });
    expect(preview[2]).toMatchObject({ suggestedKind: "income", suggestedCategoryId: null });

    const commit = rows
      .slice(1)
      .map((r) =>
        r.label === "VIR LIVRET A"
          ? { ...r, kind: "transfer" as const, counterpartAccountId: u.livret }
          : { ...r, kind: r.amount < 0n ? ("expense" as const) : ("income" as const) },
      );
    expect(await u.api.bankImport.commit({ accountId: u.courant, rows: commit })).toEqual({
      created: 5,
      confirmed: 0,
      skipped: 0,
      conflicts: [],
    });
    // Rejouer le même lot (réseau coupé, double clic) ne recrée rien.
    expect(await u.api.bankImport.commit({ accountId: u.courant, rows: commit })).toEqual({
      created: 0,
      confirmed: 0,
      skipped: 5,
      conflicts: [],
    });
    const again = await u.api.bankImport.preview({ accountId: u.courant, rows });
    expect(again.map((p) => p.status)).toEqual([
      "duplicate",
      "imported",
      "imported",
      "imported",
      "imported",
      "imported",
    ]);

    // Soldes : 1 000 − 12,50 (manuelle) − 30 (octobre) − 45,20 + 2 100 − 300 − 2,50 × 2.
    const accounts = await u.api.account.list();
    expect(accounts.find((a) => a.id === u.courant)!.currentBalance).toBe(
      100000n - 1250n - 3000n - 4520n + 210000n - 30000n - 500n,
    );
    expect(accounts.find((a) => a.id === u.livret)!.currentBalance).toBe(30000n);
    // Le virement vers le livret n'est ni une dépense ni un revenu.
    const november = await u.api.stats.month({ month: "2026-11" });
    expect(november).toMatchObject({ income: 210000n, expense: 1250n + 4520n + 500n });
  });

  it("une ligne du relevé valide l'échéance prévue au lieu de créer un doublon", async () => {
    const u = await newUser();
    await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 20 },
      startDate: "2026-12-01",
      template: {
        type: "expense",
        accountId: u.courant,
        amount: "540",
        label: "Loyer",
        categoryId: u.cat("Loyer"),
      },
    });
    await u.api.recurring.sync();
    const row = { date: "2026-12-19", amount: -54500n, label: "PRLV AGENCE IMMO" };
    const [key] = importKeys([row]);
    const [p] = await u.api.bankImport.preview({
      accountId: u.courant,
      rows: [{ ...row, key: key! }],
    });
    expect(p).toMatchObject({ status: "planned", match: { label: "Loyer", amount: -54000n } });
    const result = await u.api.bankImport.commit({
      accountId: u.courant,
      rows: [{ ...row, key: key!, kind: "expense", plannedId: p!.match!.id }],
    });
    expect(result).toEqual({ created: 0, confirmed: 1, skipped: 0, conflicts: [] });
    const [loyer] = await db
      .select()
      .from(schema.transaction)
      .where(eq(schema.transaction.id, p!.match!.id));
    expect(loyer).toMatchObject({
      status: "cleared",
      amount: -54500n,
      date: "2026-12-19",
      source: "import",
    });
    // Réimport : déjà importée.
    const [again] = await u.api.bankImport.preview({
      accountId: u.courant,
      rows: [{ ...row, key: key! }],
    });
    expect(again!.status).toBe("imported");
  });

  it("isolation : compte, catégorie, autre compte et échéance d'un autre utilisateur refusés", async () => {
    const a = await newUser();
    const b = await newUser();
    const rows = withKeys().slice(1, 2);
    await expect(b.api.bankImport.preview({ accountId: a.courant, rows })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const line = { ...rows[0]!, kind: "expense" as const };
    await expect(
      b.api.bankImport.commit({ accountId: a.courant, rows: [line] }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      b.api.bankImport.commit({
        accountId: b.courant,
        rows: [{ ...line, categoryId: a.cat("Courses") }],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      b.api.bankImport.commit({
        accountId: b.courant,
        rows: [{ ...line, kind: "transfer", counterpartAccountId: a.livret }],
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Échéance d'un autre utilisateur : ni validée ni créée, signalée en conflit.
    await a.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 20 },
      startDate: "2026-12-01",
      template: { type: "expense", accountId: a.courant, amount: "540", label: "Loyer" },
    });
    await a.api.recurring.sync();
    const [aPlanned] = await db
      .select()
      .from(schema.transaction)
      .where(eq(schema.transaction.accountId, a.courant));
    const [loyer] = keyed([{ date: "2026-12-20", amount: -54000n, label: "LOYER" }]);
    expect(
      await b.api.bankImport.commit({
        accountId: b.courant,
        rows: [{ ...loyer!, kind: "expense", plannedId: aPlanned!.id }],
      }),
    ).toMatchObject({ created: 0, confirmed: 0, conflicts: [loyer!.key] });
    const [still] = await db
      .select()
      .from(schema.transaction)
      .where(eq(schema.transaction.id, aPlanned!.id));
    expect(still!.status).toBe("planned");
    // Rien n'a été créé chez B (lot annulé en entier).
    const list = await b.api.transaction.list({ limit: 50, offset: 0 });
    expect(list.items).toHaveLength(0);
  });

  it("validation : signe incohérent, transfert sans compte, lot trop gros", async () => {
    const u = await newUser();
    const [r] = withKeys();
    await expect(
      u.api.bankImport.commit({ accountId: u.courant, rows: [{ ...r!, kind: "income" }] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      u.api.bankImport.commit({ accountId: u.courant, rows: [{ ...r!, kind: "transfer" }] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const many = keyed(Array.from({ length: 201 }, (_, n) => ({ ...r!, label: `L${n}` })));
    await expect(
      u.api.bankImport.commit({
        accountId: u.courant,
        rows: many.map((m) => ({ ...m, kind: "expense" as const })),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      u.api.bankImport.preview({
        accountId: u.courant,
        rows: [{ ...r!, key: "pas-une-empreinte" }],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      u.api.bankImport.preview({ accountId: u.courant, rows: [{ ...r!, date: "0001-01-01" }] }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
  it("doublons entre imports : supprimée, libellé changé, cafés à cheval, transfert puis livret", async () => {
    const u = await newUser();
    const first = keyed([
      { date: "2026-11-06", amount: -250n, label: "CB CAFE" },
      { date: "2026-11-07", amount: -999n, label: "CB BOULANGERIE" },
      { date: "2026-11-10", amount: -30000n, label: "VIR LIVRET A" },
    ]);
    const res = await u.api.bankImport.commit({
      accountId: u.courant,
      rows: [
        { ...first[0]!, kind: "expense" },
        { ...first[1]!, kind: "expense" },
        { ...first[2]!, kind: "transfer", counterpartAccountId: u.livret },
      ],
    });
    expect(res.created).toBe(3);
    // Supprimée après import : jamais recréée.
    const [boulangerie] = await db
      .select()
      .from(schema.transaction)
      .where(
        and(
          eq(schema.transaction.label, "CB BOULANGERIE"),
          eq(schema.transaction.accountId, u.courant),
        ),
      );
    await u.api.transaction.delete({ id: boulangerie!.id });
    const second = keyed([
      { date: "2026-11-06", amount: -250n, label: "CB CAFE" },
      { date: "2026-11-06", amount: -250n, label: "CB CAFE" },
      { date: "2026-11-07", amount: -999n, label: "CB BOULANGERIE" },
      // Même opération, libellé enrichi par la banque une fois comptabilisée.
      { date: "2026-11-10", amount: -30000n, label: "VIR LIVRET A REF 2026-11" },
    ]);
    const preview = await u.api.bankImport.preview({ accountId: u.courant, rows: second });
    expect(preview.map((p) => p.status)).toEqual(["imported", "new", "imported", "duplicate"]);
    const again = await u.api.bankImport.commit({
      accountId: u.courant,
      rows: [{ ...second[2]!, kind: "expense" }],
    });
    expect(again).toMatchObject({ created: 0, skipped: 1 });
    // Relevé du livret, virement reçu 4 jours plus tard : la jambe d'entrée existe déjà.
    const livret = keyed([
      { date: "2026-11-14", amount: 30000n, label: "VIR RECU DE COMPTE COURANT" },
    ]);
    const [p] = await u.api.bankImport.preview({ accountId: u.livret, rows: livret });
    expect(p).toMatchObject({ status: "duplicate", match: { type: "transfer" } });
  });

  it("propose un transfert : déjà fait pour ce libellé, ou nom du compte dans le libellé", async () => {
    const u = await newUser();
    const [vir] = keyed([{ date: "2026-11-10", amount: -30000n, label: "VIR PERMANENT EPARGNE" }]);
    await u.api.bankImport.commit({
      accountId: u.courant,
      rows: [{ ...vir!, kind: "transfer", counterpartAccountId: u.livret }],
    });
    const next = keyed([
      { date: "2026-12-10", amount: -30000n, label: "VIR PERMANENT EPARGNE" },
      { date: "2026-12-11", amount: -5000n, label: "VIREMENT VERS LIVRET A" },
      { date: "2026-12-12", amount: -1500n, label: "CB CINEMA" },
    ]);
    const preview = await u.api.bankImport.preview({ accountId: u.courant, rows: next });
    expect(preview.map((p) => [p.suggestedKind, p.suggestedCounterpartAccountId])).toEqual([
      ["transfer", u.livret],
      ["transfer", u.livret],
      ["expense", null],
    ]);
  });

  it("échéance validée entre l'aperçu et l'import : conflit signalé, rien de doublé", async () => {
    const u = await newUser();
    await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 20 },
      startDate: "2026-12-01",
      template: { type: "expense", accountId: u.courant, amount: "540", label: "Loyer" },
    });
    await u.api.recurring.sync();
    const [row] = keyed([{ date: "2026-12-20", amount: -54000n, label: "PRLV LOYER" }]);
    const [p] = await u.api.bankImport.preview({ accountId: u.courant, rows: [row!] });
    expect(p!.status).toBe("planned");
    await u.api.recurring.confirm({ transactionId: p!.match!.id });
    const result = await u.api.bankImport.commit({
      accountId: u.courant,
      rows: [{ ...row!, kind: "expense", plannedId: p!.match!.id }],
    });
    expect(result).toEqual({ created: 0, confirmed: 0, skipped: 0, conflicts: [row!.key] });
    const [again] = await u.api.bankImport.preview({ accountId: u.courant, rows: [row!] });
    expect(again!.status).toBe("duplicate");
    const [other] = keyed([{ ...row!, label: "AUTRE" }]);
    await expect(
      u.api.bankImport.commit({
        accountId: u.courant,
        rows: [
          { ...row!, kind: "expense", plannedId: p!.match!.id },
          { ...other!, kind: "expense", plannedId: p!.match!.id },
        ],
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("masque l'IBAN d'un libellé, même envoyé tel quel à l'API", async () => {
    const u = await newUser();
    const [row] = keyed([
      { date: "2026-11-05", amount: 10000n, label: "VIR DE M X FR7630006000011234567890189" },
    ]);
    await u.api.bankImport.commit({ accountId: u.courant, rows: [{ ...row!, kind: "income" }] });
    const [t] = await db
      .select({ label: schema.transaction.label })
      .from(schema.transaction)
      .where(eq(schema.transaction.accountId, u.courant));
    expect(t!.label).toBe("VIR DE M X IBAN ****0189");
  });
});
