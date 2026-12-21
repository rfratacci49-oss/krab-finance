/**
 * Scénario financier de bout en bout (inspiré du fichier Excel de janvier) :
 * soldes, transferts, ajustements, remboursements, ventilations, projets, budgets, statistiques.
 * Nécessite DATABASE_URL vers une base migrée.
 */
import { createDb, createDefaultCategories, schema } from "@krab/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("scénario financier", () => {
  const { db, client } = createDb(url);
  type Caller = ReturnType<typeof appRouter.createCaller>;

  async function newUser(): Promise<{ api: Caller; cat: (name: string) => string }> {
    const id = `fin-${crypto.randomUUID()}`;
    await db.insert(schema.user).values({ id, name: "Krab", email: `${id}@example.test` });
    await createDefaultCategories(db, id);
    const api = appRouter.createCaller({
      db,
      session: { user: { id, name: "Krab", email: "" } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
    } as unknown as Context);
    const cats = await api.category.list();
    return {
      api,
      cat: (name) => {
        const c = cats.find((x) => x.name === name);
        if (!c) throw new Error(`catégorie ${name}`);
        return c.id;
      },
    };
  }

  let api: Caller;
  let cat: (name: string) => string;
  let courant: string;
  let livret: string;
  let vacances: string;
  let groceries: string;

  beforeAll(async () => {
    ({ api, cat } = await newUser());
    courant = (
      await api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "1000",
        openingDate: "2025-12-01",
      })
    ).id;
    livret = (
      await api.account.create({
        name: "Livret A",
        type: "savings_regulated",
        openingDate: "2025-12-01",
      })
    ).id;
    vacances = (
      await api.project.create({
        name: "Vacances",
        startDate: "2026-01-01",
        expenses: [
          { name: "Billets", amount: "500" },
          { name: "Hôtel", amount: "300" },
        ],
      })
    ).id;

    const base = { accountId: courant, date: "2026-01-05" } as const;
    await api.transaction.create({
      ...base,
      type: "income",
      amount: "1250",
      label: "Salaire",
      categoryId: cat("Salaire"),
    });
    await api.transaction.create({
      ...base,
      type: "income",
      amount: "200",
      label: "CAF",
      categoryId: cat("APL"),
    });
    await api.transaction.create({
      ...base,
      type: "expense",
      amount: "540",
      label: "Loyer",
      categoryId: cat("Loyer"),
    });
    groceries = (
      await api.transaction.create({
        ...base,
        date: "2026-01-10",
        type: "expense",
        amount: "60",
        label: "Supermarché",
        splits: [
          { amount: "40", categoryId: cat("Courses") },
          { amount: "20", categoryId: cat("Vacances"), projectId: vacances },
        ],
      })
    ).id;
    await api.transaction.transfer({
      fromAccountId: courant,
      toAccountId: livret,
      amount: "100",
      date: "2026-01-06",
    });
    await api.transaction.adjustBalance({
      accountId: livret,
      targetBalance: "150",
      date: "2026-01-31",
    });
    await api.transaction.create({
      ...base,
      date: "2026-01-20",
      type: "refund",
      amount: "10",
      label: "Remboursement",
      categoryId: cat("Courses"),
      refundOfId: groceries,
    });

    for (const [name, category, planned] of [
      ["Salaire", "Salaire", "1250"],
      ["Logement", "Logement", "540"],
      ["Courses", "Courses", "250"],
      ["Vacances", "Vacances", "100"],
      ["Épargne", "Épargne", "100"],
    ] as const) {
      await api.budget.upsertLine({
        month: "2026-01",
        name,
        categoryId: cat(category),
        planned,
        rollover: name === "Courses" ? "carry_remaining" : "none",
      });
    }
  });

  afterAll(() => client.end());

  it("soldes : transferts et ajustements déplacent l'argent, au centime près", async () => {
    const accounts = await api.account.list();
    expect(accounts.find((a) => a.id === courant)!.currentBalance).toBe(176000n); // 1000+1250+200-540-60-100+10
    expect(accounts.find((a) => a.id === livret)!.currentBalance).toBe(15000n); // 100 + ajustement 50
    expect((await api.account.netWorth()).total).toBe(191000n);
  });

  it("statistiques : transferts et ajustements exclus, remboursement déduit, ventilation comptée une fois", async () => {
    const m = await api.stats.month({ month: "2026-01" });
    expect(m.income).toBe(145000n);
    expect(m.expense).toBe(59000n); // 540 + 60 - 10
    expect(m.savingsCapacity).toBe(86000n);
    expect(m.savings).toBe(10000n); // le transfert seulement, pas l'ajustement
    expect(m.byCategory.reduce((a, c) => a + c.amount, 0n)).toBe(m.expense);
  });

  it("budget : consommé, restant, sous-catégories, épargne, reste à vivre", async () => {
    const b = (await api.budget.get({ month: "2026-01" }))!;
    const line = (n: string) => b.lines.find((l) => l.name === n)!;
    expect(line("Courses").consumed).toBe(3000n); // 40 - 10 remboursés
    expect(line("Courses").remaining).toBe(22000n);
    expect(line("Logement").consumed).toBe(54000n); // via la sous-catégorie Loyer
    expect(line("Logement").status).toBe("ok"); // charge fixe payée : pas d'alerte
    expect(line("Vacances").consumed).toBe(2000n);
    expect(line("Épargne").consumed).toBe(10000n);
    expect(line("Salaire").consumed).toBe(125000n);
    expect(b.summary.expectedIncome).toBe(125000n);
    expect(b.summary.resteAVivre).toBe(71000n); // 1250 - 540
    expect(b.summary.resteAAffecter).toBe(26000n); // 1250 - (540+250+100+100)
  });

  it("projet : dépensé et avancement", async () => {
    const p = await api.project.get({ id: vacances });
    expect(p.spent).toBe(2000n);
    expect(p.remaining).toBe(78000n);
    expect(p.progressBp).toBe(250n);
  });

  it("projet hors budget mensuel : compte dans le projet et les stats, pas dans l'enveloppe", async () => {
    await api.project.update({ id: vacances, countsInMonthlyBudget: false });
    const b = (await api.budget.get({ month: "2026-01" }))!;
    expect(b.lines.find((l) => l.name === "Vacances")!.consumed).toBe(0n);
    expect((await api.stats.month({ month: "2026-01" })).expense).toBe(59000n);
    await api.project.update({ id: vacances, countsInMonthlyBudget: true });
  });

  it("modifier puis supprimer une dépense recalcule soldes et budgets ; la restauration aussi", async () => {
    const loyer = (await api.transaction.list({ search: "Loyer" })).items[0]!;
    await api.transaction.update({
      id: loyer.id,
      type: "expense",
      accountId: courant,
      amount: "600",
      date: "2026-01-05",
      label: "Loyer",
      categoryId: cat("Loyer"),
    });
    let b = (await api.budget.get({ month: "2026-01" }))!;
    expect(b.lines.find((l) => l.name === "Logement")!.status).toBe("over");
    await api.transaction.delete({ id: loyer.id });
    b = (await api.budget.get({ month: "2026-01" }))!;
    expect(b.lines.find((l) => l.name === "Logement")!.consumed).toBe(0n);
    expect((await api.account.list()).find((a) => a.id === courant)!.currentBalance).toBe(230000n);
    await api.transaction.restore({ id: loyer.id });
    await api.transaction.update({
      id: loyer.id,
      type: "expense",
      accountId: courant,
      amount: "540",
      date: "2026-01-05",
      label: "Loyer",
      categoryId: cat("Loyer"),
    });
    expect((await api.account.list()).find((a) => a.id === courant)!.currentBalance).toBe(176000n);
  });

  it("dupliquer crée une copie en attente à la date choisie, avec les mêmes ventilations", async () => {
    const copy = await api.transaction.duplicate({ id: groceries, date: "2026-03-02" });
    expect(copy.status).toBe("pending");
    expect(copy.amount).toBe(-6000n);
    const listed = (await api.transaction.list({ from: "2026-03-01", to: "2026-03-31" })).items;
    expect(new Set(listed[0]!.splits.map((s) => s.amount))).toEqual(new Set([-4000n, -2000n]));
    await api.transaction.delete({ id: copy.id });
  });

  it("supprimer un transfert supprime ses deux jambes", async () => {
    const t = await api.transaction.transfer({
      fromAccountId: courant,
      toAccountId: livret,
      amount: "5",
      date: "2026-01-07",
    });
    await api.transaction.delete({ id: t.legs[0]!.id });
    const list = await api.transaction.list({ types: ["transfer"] });
    expect(list.items.some((i) => i.transferId === t.transferId)).toBe(false);
    expect((await api.account.netWorth()).total).toBe(191000n);
  });

  it("reprendre le mois précédent copie les lignes et reporte le reliquat", async () => {
    const r = await api.budget.copyFromPrevious({ month: "2026-02" });
    expect(r.copied).toBe(5);
    const feb = (await api.budget.get({ month: "2026-02" }))!;
    const courses = feb.lines.find((l) => l.name === "Courses")!;
    expect(courses.carryOver).toBe(22000n);
    expect(courses.available).toBe(47000n);
    expect(feb.lines.find((l) => l.name === "Vacances")!.carryOver).toBe(0n);
    // Une deuxième copie n'ajoute pas de doublon
    expect((await api.budget.copyFromPrevious({ month: "2026-02" })).copied).toBe(0);
  });

  it("une dépense datée du 31/01 compte en janvier, pas en février", async () => {
    await api.transaction.create({
      type: "expense",
      accountId: courant,
      amount: "7",
      date: "2026-01-31",
      label: "Boulangerie",
      categoryId: cat("Courses"),
    });
    expect((await api.stats.month({ month: "2026-02" })).expense).toBe(0n);
    expect((await api.stats.month({ month: "2026-01" })).expense).toBe(59700n);
  });

  it("évolution : patrimoine en fin de mois", async () => {
    const evo = await api.stats.evolution({ endMonth: "2026-01", months: 2 });
    expect(evo.map((e) => e.month)).toEqual(["2025-12", "2026-01"]);
    expect(evo[0]!.netWorth).toBe(100000n);
    expect(evo[1]!.netWorth).toBe(190300n);
  });

  it("refuse une ventilation déséquilibrée et une catégorie de mauvais type", async () => {
    await expect(
      api.transaction.create({
        type: "expense",
        accountId: courant,
        amount: "10",
        date: "2026-01-02",
        label: "X",
        splits: [{ amount: "4", categoryId: cat("Courses") }, { amount: "5" }],
      }),
    ).rejects.toThrow(/ventilations/);
    await expect(
      api.transaction.create({
        type: "income",
        accountId: courant,
        amount: "10",
        date: "2026-01-02",
        label: "X",
        categoryId: cat("Courses"),
      }),
    ).rejects.toThrow(/catégorie de revenu/);
  });

  it("isole les utilisateurs : impossible d'utiliser le compte, la catégorie ou le projet d'un autre", async () => {
    const other = await newUser();
    const own = (
      await other.api.account.create({ name: "Mien", type: "checking", openingDate: "2026-01-01" })
    ).id;
    await expect(
      other.api.transaction.create({
        type: "expense",
        accountId: courant,
        amount: "1",
        date: "2026-01-02",
        label: "X",
      }),
    ).rejects.toThrow(/introuvable/);
    await expect(
      other.api.transaction.create({
        type: "expense",
        accountId: own,
        amount: "1",
        date: "2026-01-02",
        label: "X",
        categoryId: cat("Courses"),
      }),
    ).rejects.toThrow(/introuvable/);
    await expect(
      other.api.transaction.create({
        type: "expense",
        accountId: own,
        amount: "1",
        date: "2026-01-02",
        label: "X",
        projectId: vacances,
      }),
    ).rejects.toThrow(/introuvable/);
    await expect(
      other.api.transaction.transfer({
        fromAccountId: own,
        toAccountId: livret,
        amount: "1",
        date: "2026-01-02",
      }),
    ).rejects.toThrow(/introuvable/);
    await expect(other.api.project.get({ id: vacances })).rejects.toThrow(/introuvable/);
    expect((await other.api.transaction.list({})).items).toEqual([]);
    expect(await other.api.budget.get({ month: "2026-01" })).toBeNull();
  });

  it("concurrence : 20 écritures simultanées sur un même compte donnent un solde exact", async () => {
    const { api: a } = await newUser();
    const acc = (await a.account.create({ name: "C", type: "checking", openingDate: "2026-01-01" }))
      .id;
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        a.transaction.create({
          type: "income",
          accountId: acc,
          amount: "1,01",
          date: "2026-01-02",
          label: `R${i}`,
        }),
      ),
    );
    expect((await a.account.list()).find((x) => x.id === acc)!.currentBalance).toBe(2020n);
  });

  it("épargne : une ligne par livret, sans compter deux fois le même transfert", async () => {
    const { api: a, cat: c } = await newUser();
    const cc = (
      await a.account.create({
        name: "CC",
        type: "checking",
        initialBalance: "1000",
        openingDate: "2026-01-01",
      })
    ).id;
    const la = (
      await a.account.create({ name: "LA", type: "savings_regulated", openingDate: "2026-01-01" })
    ).id;
    const ldds = (
      await a.account.create({ name: "LDDS", type: "savings_regulated", openingDate: "2026-01-01" })
    ).id;
    await a.transaction.transfer({
      fromAccountId: cc,
      toAccountId: la,
      amount: "100",
      date: "2026-01-03",
    });
    await a.transaction.transfer({
      fromAccountId: cc,
      toAccountId: ldds,
      amount: "30",
      date: "2026-01-03",
    });
    await a.budget.upsertLine({
      month: "2026-01",
      name: "Livret A",
      categoryId: c("Épargne"),
      accountId: la,
      planned: "100",
    });
    await a.budget.upsertLine({
      month: "2026-01",
      name: "Épargne autre",
      categoryId: c("Épargne"),
      planned: "50",
    });
    await a.budget.upsertLine({
      month: "2026-01",
      name: "Épargne bis",
      categoryId: c("Épargne"),
      planned: "0",
    });
    const b = (await a.budget.get({ month: "2026-01" }))!;
    const l = (n: string) => b.lines.find((x) => x.name === n)!.consumed;
    expect([l("Livret A"), l("Épargne autre"), l("Épargne bis")]).toEqual([10000n, 3000n, 0n]);
  });

  it("une ligne sur une sous-catégorie n'est pas comptée aussi dans la ligne parente", async () => {
    const { api: a, cat: c } = await newUser();
    const cc = (await a.account.create({ name: "CC", type: "checking", openingDate: "2026-01-01" }))
      .id;
    await a.transaction.create({
      type: "expense",
      accountId: cc,
      amount: "540",
      date: "2026-01-05",
      label: "Loyer",
      categoryId: c("Loyer"),
    });
    await a.transaction.create({
      type: "expense",
      accountId: cc,
      amount: "36",
      date: "2026-01-05",
      label: "Box",
      categoryId: c("Internet"),
    });
    await a.budget.upsertLine({
      month: "2026-01",
      name: "Logement",
      categoryId: c("Logement"),
      planned: "600",
    });
    await a.budget.upsertLine({
      month: "2026-01",
      name: "Loyer",
      categoryId: c("Loyer"),
      planned: "540",
    });
    const b = (await a.budget.get({ month: "2026-01" }))!;
    expect(b.lines.find((x) => x.name === "Loyer")!.consumed).toBe(54000n);
    expect(b.lines.find((x) => x.name === "Logement")!.consumed).toBe(3600n);
  });

  it("catégories : un seul niveau de sous-catégorie, nature non modifiable une fois utilisée", async () => {
    const { api: a, cat: c } = await newUser();
    await expect(
      a.category.create({ name: "X", kind: "expense", group: "fixed", parentId: c("Loyer") }),
    ).rejects.toThrow(/sous-catégorie/);
    await expect(
      a.category.create({ name: "X", kind: "income", group: "income", parentId: c("Logement") }),
    ).rejects.toThrow(/même nature/);
    await expect(
      a.category.update({ id: c("Logement"), parentId: c("Transport") }),
    ).rejects.toThrow(/sous-catégories/);
    const cc = (await a.account.create({ name: "CC", type: "checking", openingDate: "2026-01-01" }))
      .id;
    await a.transaction.create({
      type: "expense",
      accountId: cc,
      amount: "5",
      date: "2026-01-05",
      label: "Pain",
      categoryId: c("Courses"),
    });
    await expect(a.category.update({ id: c("Courses"), kind: "income" })).rejects.toThrow(
      /déjà utilisée/,
    );
  });

  it("une transaction d'un compte archivé reste modifiable", async () => {
    const { api: a } = await newUser();
    const cc = (
      await a.account.create({ name: "Ancien", type: "checking", openingDate: "2026-01-01" })
    ).id;
    const t = await a.transaction.create({
      type: "expense",
      accountId: cc,
      amount: "5",
      date: "2026-01-05",
      label: "Pain",
    });
    await a.account.archive({ id: cc });
    await expect(
      a.transaction.update({
        id: t.id,
        type: "expense",
        accountId: cc,
        amount: "5",
        date: "2026-01-05",
        label: "Pain complet",
      }),
    ).resolves.toBeDefined();
  });

  it("une transaction ne peut pas se rembourser elle-même", async () => {
    const u = await newUser();
    const acc = (
      await u.api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "0",
        openingDate: "2026-01-01",
      })
    ).id;
    const input = {
      accountId: acc,
      date: "2026-01-05",
      type: "expense" as const,
      amount: "20",
      label: "Courses",
      categoryId: u.cat("Courses"),
    };
    const tx = await u.api.transaction.create(input);
    await expect(
      u.api.transaction.update({
        id: tx.id,
        ...input,
        type: "refund",
        categoryId: u.cat("Courses"),
        refundOfId: tx.id,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  async function freshAccounts(u: Awaited<ReturnType<typeof newUser>>) {
    const cc = (
      await u.api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "1000",
        openingDate: "2026-01-01",
      })
    ).id;
    const la = (
      await u.api.account.create({
        name: "Livret A",
        type: "savings_regulated",
        openingDate: "2026-01-01",
      })
    ).id;
    return { cc, la };
  }

  describe("R3 : modifier le montant d'une transaction ventilée", () => {
    async function splitTx() {
      const u = await newUser();
      const { cc } = await freshAccounts(u);
      const base = {
        type: "expense" as const,
        accountId: cc,
        date: "2026-01-10",
        label: "Supermarché",
      };
      const tx = await u.api.transaction.create({
        ...base,
        amount: "60",
        splits: [
          { amount: "40", categoryId: u.cat("Courses") },
          { amount: "20", categoryId: u.cat("Loisirs"), note: "jeu" },
        ],
      });
      return { u, cc, base, tx };
    }

    it("sans nouvelles ventilations : rééquilibrage proportionnel au centime, somme exacte", async () => {
      const { u, cc, base, tx } = await splitTx();
      await u.api.transaction.update({ id: tx.id, ...base, amount: "61" });
      const got = await u.api.transaction.get({ id: tx.id });
      expect(got.amount).toBe(-6100n);
      // 6100 × 2/3 = 4066,67 et 6100 × 1/3 = 2033,33 : le centime restant va au plus fort reste.
      expect(got.splits.map((s) => [s.categoryId, s.amount, s.note])).toEqual([
        [u.cat("Courses"), -4067n, null],
        [u.cat("Loisirs"), -2033n, "jeu"],
      ]);
      expect((await u.api.account.list()).find((a) => a.id === cc)!.currentBalance).toBe(93900n);
      const m = await u.api.stats.month({ month: "2026-01" });
      expect(m.expense).toBe(6100n);
      expect(m.byCategory.reduce((a, c) => a + c.amount, 0n)).toBe(6100n);
    });

    it("conserve aussi la catégorie d'une transaction non ventilée", async () => {
      const u = await newUser();
      const { cc } = await freshAccounts(u);
      const base = { type: "expense" as const, accountId: cc, date: "2026-01-10", label: "Pain" };
      const tx = await u.api.transaction.create({
        ...base,
        amount: "3",
        categoryId: u.cat("Courses"),
      });
      await u.api.transaction.update({ id: tx.id, ...base, amount: "3,20" });
      const got = await u.api.transaction.get({ id: tx.id });
      expect(got.splits.map((s) => [s.categoryId, s.amount])).toEqual([[u.cat("Courses"), -320n]]);
    });

    it("des ventilations fournies priment, une affectation unique explicite aussi", async () => {
      const { u, base, tx } = await splitTx();
      await u.api.transaction.update({
        id: tx.id,
        ...base,
        amount: "61",
        splits: [
          { amount: "1", categoryId: u.cat("Courses") },
          { amount: "60", categoryId: u.cat("Loisirs") },
        ],
      });
      let got = await u.api.transaction.get({ id: tx.id });
      expect(got.splits.map((s) => s.amount)).toEqual([-100n, -6000n]);
      await u.api.transaction.update({ id: tx.id, ...base, amount: "61", categoryId: null });
      got = await u.api.transaction.get({ id: tx.id });
      expect(got.splits.map((s) => [s.categoryId, s.amount])).toEqual([[null, -6100n]]);
    });

    it("refuse un montant trop faible pour garder chaque ventilation", async () => {
      const { u, base, tx } = await splitTx();
      await expect(
        u.api.transaction.update({ id: tx.id, ...base, amount: "0,01" }),
      ).rejects.toMatchObject({
        code: "BAD_REQUEST",
        message: expect.stringMatching(/ventilation/),
      });
      expect((await u.api.transaction.get({ id: tx.id })).amount).toBe(-6000n);
    });
  });

  describe("transferts dans transaction.list", () => {
    it("sans filtre de compte : une seule entrée par transfert, la jambe sortante, avec le compte d'arrivée", async () => {
      const u = await newUser();
      const { cc, la } = await freshAccounts(u);
      const t = await u.api.transaction.transfer({
        fromAccountId: cc,
        toAccountId: la,
        amount: "100",
        date: "2026-01-06",
      });
      const all = (await u.api.transaction.list({})).items;
      expect(all).toHaveLength(1);
      expect(all[0]).toMatchObject({
        transferId: t.transferId,
        accountId: cc,
        amount: -10000n,
        counterpartAccountId: la,
        counterpartAccountName: "Livret A",
        transferDirection: "out",
      });
      const onLivret = (await u.api.transaction.list({ accountId: la })).items;
      expect(onLivret).toHaveLength(1);
      expect(onLivret[0]).toMatchObject({
        accountId: la,
        amount: 10000n,
        counterpartAccountId: cc,
        counterpartAccountName: "Courant",
        transferDirection: "in",
      });
      // La pagination compte une entrée par transfert.
      const page = await u.api.transaction.list({ limit: 1 });
      expect(page.hasMore).toBe(false);
      expect((await u.api.stats.month({ month: "2026-01" })).expense).toBe(0n);
    });
  });

  describe("transaction.get", () => {
    it("renvoie la transaction avec ses ventilations ; 404 pour un autre utilisateur ou après suppression", async () => {
      const u = await newUser();
      const other = await newUser();
      const { cc } = await freshAccounts(u);
      const tx = await u.api.transaction.create({
        type: "expense",
        accountId: cc,
        amount: "12,34",
        date: "2026-01-05",
        label: "Pharmacie",
        categoryId: u.cat("Santé"),
      });
      const got = await u.api.transaction.get({ id: tx.id });
      expect(got).toMatchObject({ id: tx.id, amount: -1234n, counterpartAccountId: null });
      expect(got.splits).toHaveLength(1);
      await expect(other.api.transaction.get({ id: tx.id })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await u.api.transaction.delete({ id: tx.id });
      await expect(u.api.transaction.get({ id: tx.id })).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
    });
  });

  describe("category.recent", () => {
    it("classe les catégories par usage récent, par nature, sans archivées ni données d'un autre", async () => {
      const u = await newUser();
      const other = await newUser();
      const { cc } = await freshAccounts(u);
      const spend = (label: string, cat: string, date: string) =>
        u.api.transaction.create({
          type: "expense",
          accountId: cc,
          amount: "5",
          date,
          label,
          categoryId: u.cat(cat),
        });
      await spend("Pain", "Courses", "2026-01-02");
      await spend("Lait", "Courses", "2026-01-03");
      await spend("Ciné", "Loisirs", "2026-01-04");
      await spend("Bus", "Transport", "2026-01-01");
      await spend("Train", "Transport", "2026-01-05");
      await u.api.transaction.create({
        type: "income",
        accountId: cc,
        amount: "1000",
        date: "2026-01-05",
        label: "Salaire",
        categoryId: u.cat("Salaire"),
      });
      const recent = await u.api.category.recent({ kind: "expense" });
      // Égalité Courses / Transport (2 usages) : Transport utilisée le plus récemment.
      expect(recent.map((c) => [c.name, c.uses])).toEqual([
        ["Transport", 2],
        ["Courses", 2],
        ["Loisirs", 1],
      ]);
      expect(
        (await u.api.category.recent({ kind: "expense", limit: 1 })).map((c) => c.name),
      ).toEqual(["Transport"]);
      expect((await u.api.category.recent({ kind: "income" })).map((c) => c.name)).toEqual([
        "Salaire",
      ]);
      expect(await other.api.category.recent({ kind: "expense" })).toEqual([]);
      await u.api.category.archive({ id: u.cat("Loisirs") });
      expect((await u.api.category.recent({ kind: "expense" })).map((c) => c.name)).not.toContain(
        "Loisirs",
      );
    });
  });

  describe("transaction.update : modification concurrente", () => {
    it("CONFLICT si expectedUpdatedAt ne correspond plus ; accepté s'il est à jour ou absent", async () => {
      const u = await newUser();
      const { cc } = await freshAccounts(u);
      const base = { type: "expense" as const, accountId: cc, date: "2026-01-05", label: "Pain" };
      const tx = await u.api.transaction.create({ ...base, amount: "2" });
      const seen = (await u.api.transaction.get({ id: tx.id })).updatedAt;
      const first = await u.api.transaction.update({
        id: tx.id,
        ...base,
        amount: "3",
        expectedUpdatedAt: seen,
      });
      expect(first.updatedAt.getTime()).not.toBe(seen.getTime());
      await expect(
        u.api.transaction.update({ id: tx.id, ...base, amount: "4", expectedUpdatedAt: seen }),
      ).rejects.toMatchObject({
        code: "CONFLICT",
        message: "Cette transaction a été modifiée ailleurs, recharge-la.",
      });
      expect((await u.api.transaction.get({ id: tx.id })).amount).toBe(-300n);
      await expect(
        u.api.transaction.update({
          id: tx.id,
          ...base,
          amount: "4",
          expectedUpdatedAt: first.updatedAt.toISOString(),
        }),
      ).resolves.toMatchObject({ amount: -400n });
      await expect(
        u.api.transaction.update({ id: tx.id, ...base, amount: "5" }),
      ).resolves.toMatchObject({ amount: -500n });
    });

    it("deux modifications simultanées avec la même version : une seule passe", async () => {
      const u = await newUser();
      const { cc } = await freshAccounts(u);
      const base = { type: "expense" as const, accountId: cc, date: "2026-01-05", label: "Pain" };
      const tx = await u.api.transaction.create({ ...base, amount: "2" });
      const results = await Promise.allSettled(
        ["3", "4"].map((amount) =>
          u.api.transaction.update({ id: tx.id, ...base, amount, expectedUpdatedAt: tx.updatedAt }),
        ),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    });
  });

  describe("projets : dépenses prévues et suppression", () => {
    async function setup() {
      const u = await newUser();
      const cc = (
        await u.api.account.create({
          name: "Courant",
          type: "checking",
          initialBalance: "2000",
          openingDate: "2026-01-01",
        })
      ).id;
      const p = await u.api.project.create({
        name: "Déménagement",
        startDate: "2026-03-01",
        expenses: [{ name: "Canapé", amount: "80" }],
      });
      return { ...u, cc, projectId: p.id };
    }

    it("le budget est la somme des dépenses prévues ; chaque dépense suit son réel", async () => {
      const u = await setup();
      const four = await u.api.project.addExpense({
        projectId: u.projectId,
        name: "Four",
        amount: "249,99",
      });
      let p = await u.api.project.get({ id: u.projectId });
      expect(p.target).toBe(32999n);
      expect(p.expenses.map((e) => [e.name, e.planned])).toEqual([
        ["Canapé", 8000n],
        ["Four", 24999n],
      ]);
      const canape = p.expenses[0]!;

      // Achat du canapé (95 €) rattaché à sa dépense prévue, achat imprévu sans rattachement.
      await u.api.transaction.create({
        type: "expense",
        accountId: u.cc,
        amount: "95",
        date: "2026-03-05",
        label: "Canapé",
        categoryId: u.cat("Courses"),
        projectId: u.projectId,
        projectCategoryId: canape.id,
      });
      await u.api.transaction.create({
        type: "expense",
        accountId: u.cc,
        amount: "12",
        date: "2026-03-06",
        label: "Cartons",
        categoryId: u.cat("Courses"),
        projectId: u.projectId,
      });
      p = await u.api.project.get({ id: u.projectId });
      expect(p.spent).toBe(10700n);
      expect(p.remaining).toBe(22299n);
      expect(p.unplannedSpent).toBe(1200n);
      expect(p.expenses.find((e) => e.name === "Canapé")).toMatchObject({
        spent: 9500n,
        remaining: -1500n,
      });

      await u.api.project.updateExpense({ id: four.id, amount: "300" });
      const [listed] = await u.api.project.list();
      expect(listed!.target).toBe(38000n);

      // Une règle récurrente rattachée à la dépense prévue ne doit pas se mettre en pause.
      await u.api.recurring.create({
        rule: { freq: "MONTHLY", byMonthDay: 10 },
        startDate: "2026-03-01",
        template: {
          type: "expense",
          accountId: u.cc,
          amount: "10",
          label: "Crédit canapé",
          projectId: u.projectId,
          projectCategoryId: canape.id,
        },
      });

      // Supprimer une dépense prévue baisse le budget ; son achat reste dans le projet.
      await u.api.project.deleteExpense({ id: canape.id });
      await u.api.recurring.sync();
      const [rule] = await u.api.recurring.list();
      expect(rule).toMatchObject({ active: true, pausedReason: null });
      expect(rule!.template).toMatchObject({ projectId: u.projectId, projectCategoryId: null });
      p = await u.api.project.get({ id: u.projectId });
      expect(p.target).toBe(30000n);
      expect(p.spent).toBe(10700n);
      expect(p.unplannedSpent).toBe(10700n);
      await expect(u.api.project.updateExpense({ id: canape.id, name: "X" })).rejects.toThrow(
        /introuvable/,
      );
      await expect(
        u.api.transaction.create({
          type: "expense",
          accountId: u.cc,
          amount: "1",
          date: "2026-03-07",
          label: "X",
          projectId: u.projectId,
          projectCategoryId: canape.id,
        }),
      ).rejects.toThrow(/introuvable/);
    });

    it("supprimer un projet garde ses opérations dans les soldes et statistiques", async () => {
      const u = await setup();
      const goal = await u.api.goal.create({
        name: "Épargne déménagement",
        targetAmount: "500",
        projectId: u.projectId,
      });
      const tx = await u.api.transaction.create({
        type: "expense",
        accountId: u.cc,
        amount: "80",
        date: "2026-03-05",
        label: "Canapé",
        categoryId: u.cat("Courses"),
        projectId: u.projectId,
      });
      const expenseBefore = (await u.api.stats.month({ month: "2026-03" })).expense;

      await expect(u.api.project.delete({ id: u.projectId })).resolves.toMatchObject({
        deleted: true,
      });
      await expect(u.api.project.get({ id: u.projectId })).rejects.toThrow(/introuvable/);
      expect(await u.api.project.list({ includeArchived: true })).toEqual([]);
      const kept = await u.api.transaction.get({ id: tx.id });
      expect(kept.amount).toBe(-8000n);
      expect(kept.splits.every((s) => s.projectId === null && s.projectCategoryId === null)).toBe(
        true,
      );
      expect((await u.api.stats.month({ month: "2026-03" })).expense).toBe(expenseBefore);
      expect((await u.api.account.list()).find((a) => a.id === u.cc)!.currentBalance).toBe(192000n);
      const { goals } = await u.api.goal.list();
      expect(goals.find((g) => g.id === goal.id)?.projectId).toBeNull();
      // L'opération reste modifiable (plus de référence vers le projet supprimé).
      await expect(
        u.api.transaction.update({
          id: tx.id,
          type: "expense",
          accountId: u.cc,
          amount: "85",
          date: "2026-03-05",
          label: "Canapé",
        }),
      ).resolves.toMatchObject({ amount: -8500n });
      await expect(u.api.project.delete({ id: u.projectId })).rejects.toThrow(/introuvable/);
    });

    it("isolation : un autre utilisateur ne peut ni supprimer le projet ni toucher ses dépenses prévues", async () => {
      const u = await setup();
      const other = await newUser();
      const [expense] = (await u.api.project.get({ id: u.projectId })).expenses;
      await expect(other.api.project.delete({ id: u.projectId })).rejects.toThrow(/introuvable/);
      await expect(
        other.api.project.addExpense({ projectId: u.projectId, name: "X", amount: "1" }),
      ).rejects.toThrow(/introuvable/);
      await expect(
        other.api.project.updateExpense({ id: expense!.id, amount: "1000" }),
      ).rejects.toThrow(/introuvable/);
      await expect(other.api.project.deleteExpense({ id: expense!.id })).rejects.toThrow(
        /introuvable/,
      );
      expect((await u.api.project.get({ id: u.projectId })).target).toBe(8000n);
    });
  });

  describe("projets et enveloppes", () => {
    it("un projet par défaut ; une enveloppe n'a jamais de date de fin", async () => {
      const u = await newUser();
      const projet = await u.api.project.create({
        name: "Vacances d'été",
        startDate: "2026-07-01",
        endDate: "2026-07-31",
      });
      expect(projet.kind).toBe("project");

      await expect(
        u.api.project.create({
          kind: "envelope",
          name: "Cadeaux",
          startDate: "2026-01-01",
          endDate: "2026-12-31",
        }),
      ).rejects.toThrow(/pas de date de fin/);
      const cadeaux = await u.api.project.create({
        kind: "envelope",
        name: "Cadeaux",
        startDate: "2026-01-01",
        status: "active",
        expenses: [{ name: "Anniversaires", amount: "200" }],
      });
      expect(cadeaux).toMatchObject({ kind: "envelope", endDate: null, status: "active" });
      // Sans statut, une enveloppe est disponible d'emblée (jamais « à venir »).
      const sante = await u.api.project.create({
        kind: "envelope",
        name: "Santé",
        startDate: "2026-01-01",
      });
      expect(sante.status).toBe("active");
      await u.api.project.delete({ id: sante.id });
      await expect(u.api.project.update({ id: cadeaux.id, endDate: "2026-12-31" })).rejects.toThrow(
        /pas de date de fin/,
      );

      // Même calcul que pour un projet : réserve = Σ montants réservés.
      const listed = await u.api.project.list();
      expect(listed.map((p) => [p.name, p.kind, p.target])).toEqual([
        ["Cadeaux", "envelope", 20000n],
        ["Vacances d'été", "project", 0n],
      ]);

      // Passer un projet en enveloppe efface sa date de fin ; l'inverse la laisse vide.
      const converted = await u.api.project.update({ id: projet.id, kind: "envelope" });
      expect(converted).toMatchObject({ kind: "envelope", endDate: null, status: "active" });
      const back = await u.api.project.update({ id: projet.id, kind: "project" });
      expect(back).toMatchObject({ kind: "project", endDate: null });
    });

    it("le budget alimente une enveloppe ; payer depuis l'enveloppe ne fait pas baisser le budget", async () => {
      const u = await newUser();
      const cc = (
        await u.api.account.create({
          name: "Courant",
          type: "checking",
          initialBalance: "2000",
          openingDate: "2026-01-01",
        })
      ).id;
      const cadeaux = await u.api.project.create({
        kind: "envelope",
        name: "Cadeaux",
        startDate: "2026-01-01",
      });
      const projet = await u.api.project.create({ name: "Voyage", startDate: "2026-06-01" });

      // Seule une enveloppe peut être alimentée, et sans catégorie.
      await expect(
        u.api.budget.upsertLine({
          month: "2026-11",
          name: "X",
          projectId: projet.id,
          planned: "1",
        }),
      ).rejects.toThrow(/Seule une enveloppe/);
      await expect(
        u.api.budget.upsertLine({
          month: "2026-11",
          name: "X",
          projectId: cadeaux.id,
          categoryId: u.cat("Cadeaux"),
          planned: "1",
        }),
      ).rejects.toThrow(/ne suit pas de catégorie/);

      // Versement de 50 € en novembre : compté comme affecté, « mis de côté » d'emblée.
      await u.api.budget.upsertLine({
        month: "2026-11",
        name: "Courses",
        categoryId: u.cat("Courses"),
        planned: "300",
      });
      await u.api.budget.upsertLine({
        month: "2026-11",
        name: "Cadeaux",
        categoryId: u.cat("Cadeaux"),
        planned: "40",
      });
      await u.api.budget.upsertLine({
        month: "2026-11",
        name: "Versement Cadeaux",
        projectId: cadeaux.id,
        planned: "50",
      });
      // Un versement prévu pour un mois futur ne remplit pas encore l'enveloppe.
      await u.api.budget.upsertLine({
        month: "2099-01",
        name: "Versement Cadeaux",
        projectId: cadeaux.id,
        planned: "999",
      });

      // Dépense de 30 € payée depuis l'enveloppe, catégorie Cadeaux.
      await u.api.transaction.create({
        type: "expense",
        accountId: cc,
        amount: "30",
        date: "2026-11-10",
        label: "Livre",
        categoryId: u.cat("Cadeaux"),
        projectId: cadeaux.id,
      });

      const b = (await u.api.budget.get({ month: "2026-11" }))!;
      const line = (name: string) => b.lines.find((l) => l.name === name)!;
      expect(line("Versement Cadeaux")).toMatchObject({
        group: "envelope",
        planned: 5000n,
        consumed: 5000n,
        remaining: 0n,
        status: "ok",
      });
      // Le poste Cadeaux n'est pas consommé, rien n'est « hors budget ».
      expect(line("Cadeaux").consumed).toBe(0n);
      expect(b.summary.unbudgeted).toBe(0n);
      expect(b.summary.allocated).toBe(39000n);

      // La dépense compte une seule fois dans les statistiques ; le versement n'est pas une dépense.
      expect((await u.api.stats.month({ month: "2026-11" })).expense).toBe(3000n);

      const env = await u.api.project.get({ id: cadeaux.id });
      expect(env).toMatchObject({
        contributed: 5000n,
        target: 5000n,
        spent: 3000n,
        remaining: 2000n,
      });

      // Une enveloppe alimentée ne redevient pas un projet ; supprimée, ses versements restent des lignes libres.
      await expect(u.api.project.update({ id: cadeaux.id, kind: "project" })).rejects.toThrow(
        /alimentée par le budget/,
      );
      await u.api.project.delete({ id: cadeaux.id });
      const after = (await u.api.budget.get({ month: "2026-11" }))!;
      expect(after.lines.find((l) => l.name === "Versement Cadeaux")).toMatchObject({
        projectId: null,
        planned: 5000n,
      });
    });
  });
});
