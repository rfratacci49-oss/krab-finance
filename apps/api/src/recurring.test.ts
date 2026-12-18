/**
 * Transactions récurrentes (EPIC 9) sur une vraie base PostgreSQL : génération idempotente,
 * R6 (planned hors solde / stats / budgets), validation, échéances ignorées, transferts, autoPost,
 * fins de mois, isolation, modification, concurrence. Nécessite DATABASE_URL vers une base migrée.
 */
import { and, createDb, createDefaultCategories, eq, isNull, schema, sql } from "@krab/db";
import { afterAll, describe, expect, it } from "vitest";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import { purgeExpiredData } from "./services/account-data";
import { syncRecurring } from "./services/recurring";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("transactions récurrentes", () => {
  const { db, client } = createDb(url);
  afterAll(() => client.end());

  async function newUser(today: string) {
    const id = `rec-${crypto.randomUUID()}`;
    await db.insert(schema.user).values({ id, name: "Krab", email: `${id}@example.test` });
    await createDefaultCategories(db, id);
    const clock = { today };
    const api = appRouter.createCaller({
      db,
      session: { user: { id, name: "Krab", email: "" } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
      today: () => clock.today,
    } as unknown as Context);
    const cats = await api.category.list();
    const cat = (name: string) => {
      const c = cats.find((x) => x.name === name);
      if (!c) throw new Error(`catégorie ${name}`);
      return c.id;
    };
    const courant = (
      await api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "1000",
        openingDate: "2020-01-01",
      })
    ).id;
    const livret = (
      await api.account.create({
        name: "Livret A",
        type: "savings_regulated",
        openingDate: "2020-01-01",
      })
    ).id;
    const balance = async (accountId: string) =>
      (await api.account.list({ includeArchived: true })).find((a) => a.id === accountId)!
        .currentBalance;
    return { id, api, clock, cat, courant, livret, balance };
  }

  /** Toutes les écritures (y compris supprimées) générées par une règle. */
  const generated = (ruleId: string) =>
    db
      .select()
      .from(schema.transaction)
      .where(eq(schema.transaction.recurringRuleId, ruleId))
      .orderBy(schema.transaction.date, schema.transaction.amount);
  const alive = async (ruleId: string) => (await generated(ruleId)).filter((t) => !t.deletedAt);

  async function rent(u: Awaited<ReturnType<typeof newUser>>, extra: object = {}) {
    return u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 5 },
      startDate: "2026-01-01",
      template: {
        type: "expense",
        accountId: u.courant,
        amount: "540",
        label: "Loyer",
        categoryId: u.cat("Loyer"),
      },
      ...extra,
    });
  }

  it("loyer le 5 : échéances planned du mois et du suivant, sans doublon", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    expect(rule.description).toBe("Tous les mois le 5");
    expect(rule.rrule).toBe("FREQ=MONTHLY;BYMONTHDAY=5");
    expect(rule.nextDate).toBe("2026-01-05");
    for (let i = 0; i < 3; i++) await u.api.recurring.sync();
    await Promise.all([u.api.recurring.sync(), u.api.recurring.sync()]);
    let rows = await alive(rule.id);
    expect(rows.map((r) => [r.date, r.status, r.amount])).toEqual([
      ["2026-01-05", "planned", -54000n],
      ["2026-02-05", "planned", -54000n],
    ]);
    const jan = await u.api.recurring.upcoming({ month: "2026-01" });
    expect(jan.items).toHaveLength(1);
    expect(jan.items[0]).toMatchObject({
      date: "2026-01-05",
      status: "planned",
      amount: -54000n,
      ruleDescription: "Tous les mois le 5",
      categoryId: u.cat("Loyer"),
      overdue: false,
    });
    expect(jan.totals).toMatchObject({ plannedCount: 1, plannedExpense: 54000n });

    // Un mois plus tard : l'horizon avance d'un mois, rien n'est dupliqué.
    u.clock.today = "2026-02-10";
    await u.api.recurring.sync();
    await u.api.recurring.sync();
    rows = await alive(rule.id);
    expect(rows.map((r) => r.date)).toEqual(["2026-01-05", "2026-02-05", "2026-03-05"]);
    expect((await u.api.recurring.upcoming({ month: "2026-01" })).items[0]!.overdue).toBe(true);
  });

  it("R6 : n'affecte ni solde, ni stats, ni budget avant validation ; validation au montant ajusté", async () => {
    const u = await newUser("2026-01-02");
    await u.api.budget.upsertLine({
      month: "2026-01",
      name: "Loyer",
      categoryId: u.cat("Loyer"),
      planned: "540",
    });
    const rule = await rent(u);
    const [occ] = await alive(rule.id);

    expect(await u.balance(u.courant)).toBe(100000n);
    expect((await u.api.stats.month({ month: "2026-01" })).expense).toBe(0n);
    let line = (await u.api.budget.get({ month: "2026-01" }))!.lines[0]!;
    expect(line.consumed).toBe(0n);
    const fc = await u.api.account.forecast({ month: "2026-01" });
    const fcCourant = fc.accounts.find((a) => a.accountId === u.courant)!;
    expect(fcCourant).toMatchObject({
      currentBalance: 100000n,
      plannedTotal: -54000n,
      forecastBalance: 46000n,
    });
    // Février : le loyer de janvier et celui de février restent prévus.
    expect(
      (await u.api.account.forecast({ month: "2026-02" })).accounts.find(
        (a) => a.accountId === u.courant,
      )!.forecastBalance,
    ).toBe(-8000n);

    const confirmed = await u.api.recurring.confirm({
      transactionId: occ!.id,
      amount: "550",
      date: "2026-01-06",
    });
    expect(confirmed).toMatchObject({ amount: -55000n, date: "2026-01-06", status: "cleared" });
    expect(await u.balance(u.courant)).toBe(45000n);
    expect((await u.api.stats.month({ month: "2026-01" })).expense).toBe(55000n);
    line = (await u.api.budget.get({ month: "2026-01" }))!.lines[0]!;
    expect(line.consumed).toBe(55000n);
    const tx = await u.api.transaction.get({ id: occ!.id });
    expect(tx.splits.map((s) => s.amount)).toEqual([-55000n]);
    expect(tx.occurrenceDate).toBe("2026-01-05");
    await expect(u.api.recurring.confirm({ transactionId: occ!.id })).rejects.toThrow(
      "Cette échéance est déjà validée",
    );
    // La date déplacée ne libère pas l'échéance : pas de régénération du 5.
    await syncRecurring(db, u.id, "2026-01-07");
    expect((await alive(rule.id)).filter((r) => r.date.startsWith("2026-01"))).toHaveLength(1);
  });

  it("R3 : validation d'une échéance ventilée → ventilations rééquilibrées", async () => {
    const u = await newUser("2026-01-02");
    const rule = await u.api.recurring.create({
      rule: { freq: "WEEKLY", interval: 2, byDay: ["MO"] },
      startDate: "2026-01-01",
      template: {
        type: "expense",
        accountId: u.courant,
        amount: "60",
        label: "Courses drive",
        splits: [
          { amount: "40", categoryId: u.cat("Courses") },
          { amount: "20", categoryId: u.cat("Loisirs") },
        ],
      },
    });
    expect(rule.description).toBe("Toutes les 2 semaines le lundi");
    const rows = await alive(rule.id);
    // Semaine de départ : lundi 2025-12-29 (passé) → 12 janv., 26 janv., 9 fév., 23 fév.
    expect(rows.map((r) => r.date)).toEqual([
      "2026-01-12",
      "2026-01-26",
      "2026-02-09",
      "2026-02-23",
    ]);
    await u.api.recurring.confirm({ transactionId: rows[0]!.id, amount: "90" });
    const tx = await u.api.transaction.get({ id: rows[0]!.id });
    expect(tx.splits.map((s) => s.amount)).toEqual([-6000n, -3000n]);
    expect(await u.balance(u.courant)).toBe(91000n);
  });

  it("une échéance ignorée n'est jamais régénérée, même après modification de la règle", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    const feb = (await alive(rule.id)).find((r) => r.date === "2026-02-05")!;
    await u.api.recurring.skip({ transactionId: feb.id });
    await expect(u.api.recurring.skip({ transactionId: feb.id })).rejects.toThrow(
      "Échéance introuvable",
    );
    u.clock.today = "2026-01-20";
    await u.api.recurring.sync();
    await u.api.recurring.update({
      id: rule.id,
      rule: { freq: "MONTHLY", byMonthDay: 5 },
      startDate: "2026-01-01",
      template: {
        type: "expense",
        accountId: u.courant,
        amount: "560",
        label: "Loyer",
        categoryId: u.cat("Loyer"),
      },
    });
    const feb2 = await u.api.recurring.upcoming({ month: "2026-02" });
    expect(feb2.items).toHaveLength(0);
    const all = await generated(rule.id);
    expect(all.filter((r) => r.occurrenceDate === "2026-02-05")).toHaveLength(1);
    expect(all.find((r) => r.occurrenceDate === "2026-02-05")!.deletedAt).not.toBeNull();
    // Une échéance validée ne peut pas être « ignorée ».
    const jan = all.find((r) => r.date === "2026-01-05")!;
    await u.api.recurring.confirm({ transactionId: jan.id });
    await expect(u.api.recurring.skip({ transactionId: jan.id })).rejects.toThrow(
      "Cette échéance est déjà validée",
    );
  });

  it("virement mensuel vers le livret : 2 jambes liées, épargne comptée une fois après validation", async () => {
    const u = await newUser("2026-01-02");
    const rule = await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 3 },
      startDate: "2026-01-01",
      template: {
        type: "transfer",
        fromAccountId: u.courant,
        toAccountId: u.livret,
        amount: "100",
        label: "Épargne Livret A",
      },
    });
    const rows = await alive(rule.id);
    expect(rows).toHaveLength(4); // janvier et février, 2 jambes chacun
    const jan = rows.filter((r) => r.date === "2026-01-03");
    expect(jan.map((r) => r.amount)).toEqual([-10000n, 10000n]);
    expect(jan[0]!.transferId).toBe(jan[1]!.transferId);
    expect(jan.every((r) => r.status === "planned" && r.type === "transfer")).toBe(true);

    const up = await u.api.recurring.upcoming({ month: "2026-01" });
    expect(up.items).toHaveLength(1);
    expect(up.items[0]).toMatchObject({
      accountId: u.courant,
      counterpartAccountId: u.livret,
      counterpartAccountName: "Livret A",
      amount: -10000n,
    });
    expect((await u.api.stats.month({ month: "2026-01" })).savings).toBe(0n);
    expect(await u.balance(u.livret)).toBe(0n);

    // Confirmer depuis la jambe entrante valide les deux.
    await u.api.recurring.confirm({ transactionId: jan[1]!.id, amount: "120" });
    const stats = await u.api.stats.month({ month: "2026-01" });
    expect(stats.savings).toBe(12000n);
    expect(stats.expense).toBe(0n);
    expect(stats.income).toBe(0n);
    expect(await u.balance(u.courant)).toBe(88000n);
    expect(await u.balance(u.livret)).toBe(12000n);
    const legs = await db
      .select()
      .from(schema.transaction)
      .where(eq(schema.transaction.transferId, jan[0]!.transferId!));
    expect(legs.every((l) => l.status === "cleared")).toBe(true);

    // Ignorer février supprime les deux jambes.
    const feb = rows.find((r) => r.date === "2026-02-03" && r.amount < 0n)!;
    await u.api.recurring.skip({ transactionId: feb.id });
    expect((await alive(rule.id)).filter((r) => r.date === "2026-02-03")).toHaveLength(0);
  });

  it("autoPost : validée automatiquement à échéance, soldes et stats recalculés", async () => {
    const u = await newUser("2026-01-02");
    const rule = await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 2 },
      startDate: "2026-01-01",
      autoPost: true,
      template: {
        type: "income",
        accountId: u.courant,
        amount: "1250",
        label: "Salaire",
        categoryId: u.cat("Salaire"),
      },
    });
    let rows = await alive(rule.id);
    expect(rows.map((r) => [r.date, r.status])).toEqual([
      ["2026-01-02", "cleared"],
      ["2026-02-02", "planned"],
    ]);
    expect(await u.balance(u.courant)).toBe(225000n);
    u.clock.today = "2026-02-02";
    // Les lectures n'écrivent plus : rien n'est validé avant la synchronisation.
    expect((await u.api.stats.month({ month: "2026-02" })).income).toBe(0n);
    expect(await u.api.recurring.sync()).toEqual({ created: 1, posted: 1 });
    expect((await u.api.stats.month({ month: "2026-02" })).income).toBe(125000n);
    rows = await alive(rule.id);
    expect(rows.map((r) => r.status)).toEqual(["cleared", "cleared", "planned"]);
    expect(await u.balance(u.courant)).toBe(350000n);
  });

  it("autoPost d'un transfert et confirmAll", async () => {
    const u = await newUser("2026-01-02");
    await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 10 },
      startDate: "2026-01-01",
      autoPost: true,
      template: { type: "transfer", fromAccountId: u.courant, toAccountId: u.livret, amount: "50" },
    });
    await rent(u);
    u.clock.today = "2026-01-15";
    await u.api.recurring.sync();
    expect(await u.balance(u.livret)).toBe(5000n);
    expect(await u.balance(u.courant)).toBe(95000n);
    const res = await u.api.recurring.confirmAll({ month: "2026-01" });
    expect(res.count).toBe(1);
    expect(await u.balance(u.courant)).toBe(41000n);
    expect((await u.api.recurring.upcoming({ month: "2026-01" })).totals.plannedCount).toBe(0);
  });

  it("fin de mois : un 31 tombe le 28 ou le 29 février", async () => {
    const u = await newUser("2027-01-15");
    const rule = await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 31 },
      startDate: "2027-01-01",
      template: { type: "expense", accountId: u.courant, amount: "10", label: "Abonnement" },
    });
    expect((await alive(rule.id)).map((r) => r.date)).toEqual(["2027-01-31", "2027-02-28"]);
    const last = await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: -1 },
      startDate: "2028-01-01",
      template: {
        type: "expense",
        accountId: u.courant,
        amount: "10",
        label: "Épargne fin de mois",
      },
    });
    expect(last.description).toBe("Tous les mois le dernier jour");
    u.clock.today = "2028-01-20";
    await u.api.recurring.sync();
    expect((await alive(last.id)).map((r) => r.date)).toEqual(["2028-01-31", "2028-02-29"]);
  });

  it("date de fin : plus d'échéance après", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u, { endDate: "2026-01-31" });
    expect((await alive(rule.id)).map((r) => r.date)).toEqual(["2026-01-05"]);
    u.clock.today = "2026-03-01";
    await u.api.recurring.sync();
    const list = await u.api.recurring.list();
    expect(list[0]!.nextDate).toBeNull();
    expect(await alive(rule.id)).toHaveLength(1);
    await expect(rent(u, { startDate: "2026-02-01", endDate: "2026-01-31" })).rejects.toThrow(
      "La date de fin doit suivre la date de début",
    );
  });

  it("modification : les échéances validées ou retouchées restent, les futures sont régénérées", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    u.clock.today = "2026-02-01";
    await u.api.recurring.sync(); // génère mars
    let rows = await alive(rule.id);
    await u.api.recurring.confirm({ transactionId: rows[0]!.id }); // janvier validé
    // Mars retouché à la main (toujours prévu).
    const march = rows.find((r) => r.date === "2026-03-05")!;
    await u.api.transaction.update({
      id: march.id,
      type: "expense",
      accountId: u.courant,
      amount: "545",
      date: "2026-03-05",
      label: "Loyer + charges",
      status: "planned",
    });
    await u.api.recurring.update({
      id: rule.id,
      rule: { freq: "MONTHLY", byMonthDay: 5 },
      startDate: "2026-01-01",
      template: {
        type: "expense",
        accountId: u.courant,
        amount: "600",
        label: "Loyer révisé",
        categoryId: u.cat("Loyer"),
      },
    });
    rows = await alive(rule.id);
    expect(rows.map((r) => [r.date, r.status, r.amount, r.label])).toEqual([
      ["2026-01-05", "cleared", -54000n, "Loyer"],
      ["2026-02-05", "planned", -60000n, "Loyer révisé"],
      ["2026-03-05", "planned", -54500n, "Loyer + charges"],
    ]);
    expect(await u.balance(u.courant)).toBe(46000n);
  });

  it("pause, reprise et suppression", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    const paused = await u.api.recurring.pause({ id: rule.id });
    expect(paused).toMatchObject({ active: false, nextDate: null });
    expect(await alive(rule.id)).toHaveLength(0);
    u.clock.today = "2026-02-20";
    await u.api.recurring.sync();
    expect(await alive(rule.id)).toHaveLength(0);
    const resumed = await u.api.recurring.resume({ id: rule.id });
    expect(resumed.nextDate).toBe("2026-03-05");
    expect((await alive(rule.id)).map((r) => r.date)).toEqual(["2026-03-05"]);
    await u.api.recurring.confirm({ transactionId: (await alive(rule.id))[0]!.id });
    u.clock.today = "2026-03-06";
    await u.api.recurring.sync();
    const res = await u.api.recurring.delete({ id: rule.id });
    expect(res.removedPlanned).toBe(1); // avril
    expect((await alive(rule.id)).map((r) => r.status)).toEqual(["cleared"]);
    expect(await u.api.recurring.list()).toHaveLength(0);
    await expect(u.api.recurring.pause({ id: rule.id })).rejects.toThrow("Récurrence introuvable");
  });

  it("isolation entre utilisateurs", async () => {
    const alice = await newUser("2026-01-02");
    const bob = await newUser("2026-01-02");
    const rule = await rent(alice);
    const [occ] = await alive(rule.id);
    expect(await bob.api.recurring.list()).toHaveLength(0);
    expect((await bob.api.recurring.upcoming({ month: "2026-01" })).items).toHaveLength(0);
    await expect(bob.api.recurring.confirm({ transactionId: occ!.id })).rejects.toThrow(
      "Échéance introuvable",
    );
    await expect(bob.api.recurring.skip({ transactionId: occ!.id })).rejects.toThrow(
      "Échéance introuvable",
    );
    await expect(bob.api.recurring.pause({ id: rule.id })).rejects.toThrow("introuvable");
    await expect(bob.api.recurring.delete({ id: rule.id })).rejects.toThrow("introuvable");
    await expect(
      bob.api.recurring.update({
        id: rule.id,
        rule: { freq: "MONTHLY", byMonthDay: 5 },
        startDate: "2026-01-01",
        template: { type: "expense", accountId: bob.courant, amount: "1", label: "x" },
      }),
    ).rejects.toThrow("introuvable");
    await expect(
      bob.api.recurring.create({
        rule: { freq: "MONTHLY", byMonthDay: 5 },
        startDate: "2026-01-01",
        template: {
          type: "transfer",
          fromAccountId: bob.courant,
          toAccountId: alice.livret,
          amount: "1",
        },
      }),
    ).rejects.toThrow("Compte introuvable");
    await expect(
      bob.api.recurring.create({
        rule: { freq: "MONTHLY", byMonthDay: 5 },
        startDate: "2026-01-01",
        template: {
          type: "expense",
          accountId: bob.courant,
          amount: "1",
          label: "x",
          categoryId: alice.cat("Loyer"),
        },
      }),
    ).rejects.toThrow("Catégorie introuvable");
    await bob.api.recurring.confirmAll({ month: "2026-01", upToDate: "2026-01-31" });
    expect((await alive(rule.id))[0]!.status).toBe("planned");
    expect(
      (await bob.api.account.forecast({ month: "2026-01" })).accounts.map((a) => a.accountId),
    ).not.toContain(alice.courant);
  });

  it("concurrence : synchronisations parallèles sans doublon, index unique en filet", async () => {
    const u = await newUser("2026-01-02");
    const rules = await Promise.all([
      rent(u),
      u.api.recurring.create({
        rule: { freq: "WEEKLY", byDay: ["MO", "TH"] },
        startDate: "2026-01-01",
        template: {
          type: "transfer",
          fromAccountId: u.courant,
          toAccountId: u.livret,
          amount: "5",
        },
      }),
    ]);
    const counts = async () => Promise.all(rules.map(async (r) => (await alive(r.id)).length));
    const before = await counts();
    await Promise.all(Array.from({ length: 6 }, () => syncRecurring(db, u.id, "2026-03-15")));
    const after = await counts();
    expect(after[0]).toBe(before[0]! + 2); // mars et avril
    const weekly = await alive(rules[1]!.id);
    const outDates = weekly.filter((r) => r.amount < 0n).map((r) => r.occurrenceDate);
    expect(new Set(outDates).size).toBe(outDates.length);
    expect(weekly.filter((r) => r.amount > 0n)).toHaveLength(outDates.length);

    // L'index unique refuse une seconde occurrence pour la même échéance.
    const [first] = await alive(rules[0]!.id);
    await expect(
      db.transaction(async (tx) => {
        const [dup] = await tx
          .insert(schema.transaction)
          .values({
            userId: u.id,
            accountId: u.courant,
            type: "expense",
            amount: -1n,
            date: first!.date,
            label: "doublon",
            status: "planned",
            recurringRuleId: rules[0]!.id,
            occurrenceDate: first!.occurrenceDate,
          })
          .returning();
        await tx.insert(schema.transactionSplit).values({ transactionId: dup!.id, amount: -1n });
      }),
    ).rejects.toThrow();
    const stillOne = await db
      .select()
      .from(schema.transaction)
      .where(
        and(
          eq(schema.transaction.recurringRuleId, rules[0]!.id),
          eq(schema.transaction.occurrenceDate, first!.occurrenceDate!),
          isNull(schema.transaction.deletedAt),
        ),
      );
    expect(stillOne).toHaveLength(1);
  });

  it("validation des entrées", async () => {
    const u = await newUser("2026-01-02");
    await expect(
      u.api.recurring.create({
        rule: { freq: "WEEKLY", byMonthDay: 5 },
        startDate: "2026-01-01",
        template: { type: "expense", accountId: u.courant, amount: "1", label: "x" },
      }),
    ).rejects.toThrow("Le jour du mois ne s'applique qu'à une règle mensuelle");
    await expect(
      u.api.recurring.create({
        rule: { freq: "MONTHLY", byMonthDay: 5 },
        startDate: "2026-01-01",
        template: {
          type: "transfer",
          fromAccountId: u.courant,
          toAccountId: u.courant,
          amount: "1",
        },
      }),
    ).rejects.toThrow("Choisis deux comptes différents");
    await expect(
      u.api.recurring.create({
        rule: { freq: "MONTHLY", byMonthDay: 5 },
        startDate: "2026-01-01",
        template: {
          type: "expense",
          accountId: u.courant,
          amount: "1",
          label: "x",
          categoryId: u.cat("Salaire"),
        },
      }),
    ).rejects.toThrow("Choisis une catégorie de dépense");
  });
  it("lectures sans écriture ; forecast juste sans sync ; mois hors fenêtre refusés", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 3 },
      startDate: "2026-01-01",
      autoPost: true,
      template: {
        type: "transfer",
        fromAccountId: u.courant,
        toAccountId: u.livret,
        amount: "100",
      },
    });
    u.clock.today = "2026-03-10";
    const countRows = async () =>
      (
        await db
          .select({ id: schema.transaction.id })
          .from(schema.transaction)
          .where(eq(schema.transaction.userId, u.id))
      ).length;
    const before = await countRows();
    const balanceBefore = await u.balance(u.courant);
    await u.api.recurring.list();
    await u.api.recurring.upcoming({ month: "2026-04" });
    await u.api.budget.get({ month: "2026-03" });
    await u.api.stats.month({ month: "2026-03" });
    const virtual = await u.api.account.forecast({ month: "2026-05" });
    expect(await countRows()).toBe(before);
    expect(await u.balance(u.courant)).toBe(balanceBefore);

    // Forecast à la volée = forecast après génération réelle (mêmes totaux, pas de double compte).
    const res = await u.api.recurring.sync({ month: "2026-05" });
    expect(res.created).toBeGreaterThan(0);
    expect(res.posted).toBe(3); // virements autoPost des 3 janvier, 3 février et 3 mars
    const real = await u.api.account.forecast({ month: "2026-05" });
    expect(real.total.forecastBalance).toBe(virtual.total.forecastBalance);
    expect(real.accounts).toEqual(
      virtual.accounts.map((a) => {
        const r = real.accounts.find((x) => x.accountId === a.accountId)!;
        return { ...a, currentBalance: r.currentBalance, plannedTotal: r.plannedTotal };
      }),
    );
    for (const a of real.accounts)
      expect(a.forecastBalance).toBe(
        virtual.accounts.find((v) => v.accountId === a.accountId)!.forecastBalance,
      );
    // Loyer : janv. → mai (5 échéances, 540 € chacune) ; virement : 5 × 100 €.
    expect(real.accounts.find((a) => a.accountId === u.courant)!.forecastBalance).toBe(
      100000n - 5n * 54000n - 5n * 10000n,
    );
    expect((await alive(rule.id)).map((r) => r.date).at(-1)).toBe("2026-05-05");

    await expect(u.api.account.forecast({ month: "2026-02" })).rejects.toThrow(
      "Prévision possible du mois courant",
    );
    await expect(u.api.account.forecast({ month: "2027-04" })).rejects.toThrow(
      "Prévision possible du mois courant",
    );
    await u.api.account.forecast({ month: "2027-03" });
  });

  it("budget.create / copyFromPrevious génèrent les échéances jusqu'à la fin du mois", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    await u.api.budget.create({ month: "2026-04" });
    expect((await alive(rule.id)).map((r) => r.date).at(-1)).toBe("2026-04-05");
    await u.api.budget.upsertLine({ month: "2026-04", name: "Loyer", planned: "540" });
    await u.api.budget.copyFromPrevious({ month: "2026-06" });
    expect((await alive(rule.id)).map((r) => r.date).at(-1)).toBe("2026-06-05");
  });

  it("interblocage : sync et confirmAll concurrents avec des virements sur les mêmes comptes", async () => {
    const u = await newUser("2026-01-02");
    const third = (
      await u.api.account.create({ name: "Joint", type: "checking", openingDate: "2020-01-01" })
    ).id;
    const accounts = [u.courant, u.livret, third];
    // Règles quotidiennes dans tous les sens, autoPost ou non : chaque sync insère et valide des
    // centaines d'écritures sur les trois comptes (fenêtre large pour l'interblocage d'avant).
    const pairs = accounts.flatMap((from) =>
      accounts.filter((to) => to !== from).map((to) => [from, to]),
    );
    for (const [i, [from, to]] of pairs.entries()) {
      await u.api.recurring.create({
        rule: { freq: "WEEKLY", byDay: ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] },
        startDate: "2026-01-01",
        autoPost: i % 2 === 0,
        template: { type: "transfer", fromAccountId: from!, toAccountId: to!, amount: "1" },
      });
    }
    await rent(u);
    /** Virements du grand livre en continu (tous sens) tant que `done()` est faux. */
    const worker = async (k: number, date: string, done: () => boolean) => {
      for (let i = 0; !done() || i < 3; i++) {
        const from = accounts[(i + k) % 3]!;
        const to = accounts[(i + k + 1 + (k % 2)) % 3]!;
        await u.api.transaction.transfer({
          fromAccountId: from,
          toAccountId: to,
          amount: "2",
          date,
        });
      }
    };
    for (const month of ["02", "04", "06", "08"]) {
      const today = `2026-${month}-15`;
      u.clock.today = today;
      let finished = false;
      const work = Promise.all([
        syncRecurring(db, u.id, today, { until: `2026-${month}-28` }),
        u.api.recurring.confirmAll({ month: `2026-${month}` }),
        syncRecurring(db, u.id, today),
      ]).finally(() => {
        finished = true;
      });
      const results = await Promise.allSettled([
        work,
        ...Array.from({ length: 6 }, (_, k) => worker(k, today, () => finished)),
      ]);
      const failures = results.filter((r) => r.status === "rejected");
      expect(failures.map((f) => String((f as PromiseRejectedResult).reason))).toEqual([]);
    }
    // Soldes matérialisés = recalcul complet.
    for (const a of accounts) {
      const [acc] = await db.select().from(schema.account).where(eq(schema.account.id, a));
      const txs = await db
        .select()
        .from(schema.transaction)
        .where(and(eq(schema.transaction.accountId, a), isNull(schema.transaction.deletedAt)));
      const computed = txs
        .filter((t) => t.status !== "planned")
        .reduce((sum, t) => sum + t.amount, acc!.initialBalance);
      expect(acc!.currentBalance).toBe(computed);
    }
  }, 60_000);

  it("purge : une échéance ignorée à venir est conservée et jamais régénérée", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    const doomed = await rent(u, { rule: { freq: "MONTHLY", byMonthDay: 6 } });
    const rows = await alive(rule.id);
    const jan = rows.find((r) => r.date === "2026-01-05")!;
    const feb = rows.find((r) => r.date === "2026-02-05")!;
    await u.api.recurring.skip({ transactionId: jan.id });
    await u.api.recurring.skip({ transactionId: feb.id });
    await u.api.recurring.delete({ id: doomed.id });
    const doomedIds = (await generated(doomed.id)).map((r) => r.id);
    const longAgo = new Date("2025-11-01T00:00:00Z");
    await db
      .update(schema.transaction)
      .set({ deletedAt: longAgo })
      .where(
        and(eq(schema.transaction.userId, u.id), sql`${schema.transaction.deletedAt} is not null`),
      );

    await purgeExpiredData(db, new Date("2026-01-20T12:00:00Z"));
    const left = (await generated(rule.id)).map((r) => r.id);
    expect(left).not.toContain(jan.id); // échéance passée : purgée
    expect(left).toContain(feb.id); // à venir, règle vivante : conservée
    const doomedLeft = (await generated(doomed.id)).map((r) => r.id);
    expect(doomedIds.length).toBeGreaterThan(0);
    expect(doomedLeft).toEqual([]); // règle supprimée : purgées

    u.clock.today = "2026-01-20";
    await u.api.recurring.pause({ id: rule.id });
    await u.api.recurring.resume({ id: rule.id });
    await u.api.recurring.update({
      id: rule.id,
      rule: { freq: "MONTHLY", byMonthDay: 5 },
      startDate: "2026-01-01",
      template: { type: "expense", accountId: u.courant, amount: "560", label: "Loyer" },
    });
    await u.api.recurring.sync();
    const febRows = (await generated(rule.id)).filter((r) => r.occurrenceDate === "2026-02-05");
    expect(febRows).toHaveLength(1);
    expect(febRows[0]!.deletedAt).not.toBeNull();
  });

  it("référence archivée : règle mise en pause, pausedReason, pas d'autoPost, reprise refusée", async () => {
    const u = await newUser("2026-01-02");
    const loyer = await rent(u);
    const salary = await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 10 },
      startDate: "2026-01-01",
      autoPost: true,
      template: {
        type: "income",
        accountId: u.courant,
        amount: "100",
        label: "Prime",
        categoryId: u.cat("Salaire"),
      },
    });
    const transfer = await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 3 },
      startDate: "2026-01-01",
      template: { type: "transfer", fromAccountId: u.courant, toAccountId: u.livret, amount: "50" },
    });

    // Catégorie et livret archivés : revalidation à la prochaine génération (horizon → fin mars).
    const feb5 = (await alive(loyer.id)).find((r) => r.date === "2026-02-05")!.id;
    await u.api.category.archive({ id: u.cat("Loyer") });
    await u.api.account.archive({ id: u.livret });
    u.clock.today = "2026-02-01";
    await u.api.recurring.sync();
    let list = await u.api.recurring.list();
    const view = (id: string) => list.find((r) => r.id === id)!;
    expect(view(loyer.id)).toMatchObject({
      active: false,
      nextDate: null,
      pausedReason: "category_unavailable",
    });
    expect(view(transfer.id)).toMatchObject({
      active: false,
      pausedReason: "account_unavailable",
    });
    expect(view(salary.id)).toMatchObject({ active: true, pausedReason: null });
    // L'échéance passée reste (en retard) ; la future non modifiée est retirée.
    expect((await alive(loyer.id)).map((r) => r.date)).toEqual(["2026-01-05"]);
    expect((await alive(transfer.id)).map((r) => r.date)).toEqual(["2026-01-03", "2026-01-03"]);
    const [rule] = await db
      .select()
      .from(schema.recurringRule)
      .where(eq(schema.recurringRule.id, loyer.id));
    expect(rule).toMatchObject({ active: false, nextOccurrence: null });
    const logs = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.entityId, loyer.id), eq(schema.auditLog.action, "drop_planned")),
      );
    expect(logs).toHaveLength(1);
    expect(logs[0]!.diff).toEqual({ reason: "auto_pause", transactionIds: [feb5] });
    await expect(u.api.recurring.resume({ id: loyer.id })).rejects.toThrow(
      "Une catégorie de cette récurrence est archivée ou supprimée",
    );
    // Une nouvelle règle ne peut pas viser la catégorie archivée.
    await expect(rent(u)).rejects.toThrow("Une catégorie de cette récurrence est archivée");

    // Compte courant archivé avant l'échéance autoPost du 10 février : rien n'est validé.
    const balance = await u.balance(u.courant);
    await u.api.account.archive({ id: u.courant });
    u.clock.today = "2026-02-12";
    await u.api.recurring.sync();
    expect(await u.balance(u.courant)).toBe(balance);
    expect((await alive(salary.id)).map((r) => [r.date, r.status])).toEqual([
      ["2026-01-10", "cleared"],
      ["2026-02-10", "planned"],
    ]);
    list = await u.api.recurring.list();
    expect(view(salary.id)).toMatchObject({ active: false, pausedReason: "account_unavailable" });
  });

  it("pause : identifiants des échéances supprimées journalisés ; contrainte occurrence_date", async () => {
    const u = await newUser("2026-01-02");
    const rule = await rent(u);
    const ids = (await alive(rule.id)).map((r) => r.id);
    await u.api.recurring.pause({ id: rule.id });
    const [log] = await db
      .select()
      .from(schema.auditLog)
      .where(
        and(eq(schema.auditLog.entityId, rule.id), eq(schema.auditLog.action, "drop_planned")),
      );
    expect(log!.diff).toEqual({ reason: "pause", transactionIds: ids });
    await expect(
      db.insert(schema.transaction).values({
        userId: u.id,
        accountId: u.courant,
        type: "expense",
        amount: -1n,
        date: "2026-01-05",
        label: "sans échéance",
        status: "planned",
        recurringRuleId: rule.id,
      }),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`insert into recurring_rule (user_id, template, rrule) values (${u.id}, '{}', 'FREQ=MONTHLY')`,
      ),
    ).rejects.toThrow();
  });
});
