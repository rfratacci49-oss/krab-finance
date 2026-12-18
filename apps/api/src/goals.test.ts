/**
 * Objectifs d'épargne sur une vraie base PostgreSQL : répartition par priorité sans double comptage,
 * effort mensuel, date estimée, statuts, compte archivé, montant saisi, modèle de virement
 * récurrent, isolation, neutralité pour les statistiques. Nécessite DATABASE_URL (base migrée).
 */
import { createDb, createDefaultCategories, eq, schema } from "@krab/db";
import { afterAll, describe, expect, it } from "vitest";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import type { Context } from "./trpc";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;
const TODAY = "2026-12-18";

suite("objectifs d'épargne", () => {
  const { db, client } = createDb(url);
  afterAll(() => client.end());

  async function newUser() {
    const id = `goal-${crypto.randomUUID()}`;
    await db.insert(schema.user).values({ id, name: "Krab", email: `${id}@example.test` });
    await createDefaultCategories(db, id);
    const api = appRouter.createCaller({
      db,
      session: { user: { id, name: "Krab", email: "" } },
      rateLimiter: createRateLimiter(rateLimitConfigFor("test")),
      clientIp: null,
      today: () => TODAY,
    } as unknown as Context);
    const courant = (
      await api.account.create({
        name: "Courant",
        type: "checking",
        initialBalance: "10000",
        openingDate: "2020-01-01",
        isDefault: true,
      })
    ).id;
    const livret = (
      await api.account.create({
        name: "Livret A",
        type: "savings_regulated",
        initialBalance: "4100",
        openingDate: "2020-01-01",
      })
    ).id;
    // 300 € par mois sur les trois derniers mois complets (septembre à novembre) : livret à 5 000 €.
    for (const month of ["09", "10", "11"]) {
      await api.transaction.transfer({
        fromAccountId: courant,
        toAccountId: livret,
        amount: "300",
        date: `2026-${month}-10`,
      });
    }
    return { id, api, courant, livret };
  }

  const byName = <T extends { name: string }>(items: T[], name: string) => {
    const found = items.find((g) => g.name === name);
    if (!found) throw new Error(`objectif ${name}`);
    return found;
  };

  /** Livret de 5 000 € : « Urgence » (3 000 €, prioritaire) puis « Voiture » (4 000 € fin juin). */
  async function twoGoals() {
    const u = await newUser();
    const urgence = await u.api.goal.create({
      name: "Urgence",
      targetAmount: "3000",
      accountId: u.livret,
    });
    const voiture = await u.api.goal.create({
      name: "Voiture",
      targetAmount: "4000",
      targetDate: "2027-06-30",
      accountId: u.livret,
    });
    return { ...u, urgence, voiture };
  }

  it("répartit le solde du livret par priorité, sans compter deux fois le même euro", async () => {
    const u = await twoGoals();
    expect([u.urgence.priority, u.voiture.priority]).toEqual([0, 1]);
    const { goals, accounts } = await u.api.goal.list();
    expect(goals.map((g) => g.name)).toEqual(["Urgence", "Voiture"]);
    expect(byName(goals, "Urgence")).toMatchObject({
      source: "account",
      saved: 300000n,
      remaining: 0n,
      progressBp: 10000n,
      status: "reached",
      monthlyEffort: null,
      accountName: "Livret A",
    });
    expect(byName(goals, "Voiture")).toMatchObject({
      saved: 200000n,
      remaining: 200000n,
      progressBp: 5000n,
      // 2 000 € sur 6 mois (janvier à juin) = 333,333… → 333,34 €.
      monthlyEffort: 33334n,
      averageMonthlySavings: 30000n,
      // Manque 7 000 − 5 000 = 2 000 € à 300 €/mois → 7 mois.
      estimatedMonth: "2027-07",
      // Pas d'échéance prévue ce mois-ci : la prévision égale le réel.
      forecastSaved: 200000n,
    });
    expect(accounts).toEqual([
      {
        accountId: u.livret,
        name: "Livret A",
        balance: 500000n,
        allocated: 500000n,
        unallocated: 0n,
        // G5 : somme des efforts des objectifs du compte (Urgence atteint : 0).
        monthlyEffort: 33334n,
      },
    ]);
    const total = goals.reduce((s, g) => s + g.saved, 0n);
    expect(total).toBe(500000n);

    // Un retrait du livret réduit d'abord l'objectif le moins prioritaire.
    await u.api.transaction.create({
      type: "expense",
      accountId: u.livret,
      amount: "2500",
      date: "2026-12-15",
      label: "Réparation",
    });
    const after = (await u.api.goal.list()).goals;
    expect(byName(after, "Urgence").saved).toBe(250000n);
    expect(byName(after, "Voiture")).toMatchObject({ saved: 0n, remaining: 400000n });
    expect((await u.api.goal.get({ id: u.voiture.id })).saved).toBe(0n);
  });

  it("changement de priorité, objectif terminé hors répartition", async () => {
    const u = await twoGoals();
    const reordered = await u.api.goal.reorder({ ids: [u.voiture.id] });
    expect(reordered.goals.map((g) => [g.name, g.priority])).toEqual([
      ["Voiture", 0],
      ["Urgence", 1],
    ]);
    expect(byName(reordered.goals, "Voiture")).toMatchObject({ saved: 400000n, status: "reached" });
    expect(byName(reordered.goals, "Urgence").saved).toBe(100000n);

    // Terminé : affiché atteint, ne prend plus part au partage du solde.
    const done = await u.api.goal.complete({ id: u.voiture.id });
    expect(done).toMatchObject({ state: "completed", status: "reached", saved: 400000n });
    expect((await u.api.goal.get({ id: u.urgence.id })).saved).toBe(300000n);
    const reopened = await u.api.goal.complete({ id: u.voiture.id, completed: false });
    expect(reopened).toMatchObject({ state: "active", saved: 400000n });

    // Archivé : masqué de la liste par défaut, part nulle.
    await u.api.goal.archive({ id: u.voiture.id });
    expect((await u.api.goal.list()).goals.map((g) => g.name)).toEqual(["Urgence"]);
    const all = await u.api.goal.list({ includeArchived: true });
    expect(byName(all.goals, "Voiture")).toMatchObject({ status: "archived", saved: 0n });

    await expect(u.api.goal.reorder({ ids: [crypto.randomUUID()] })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("statuts : en avance, en retard, sans échéance ; date cible passée refusée", async () => {
    const u = await newUser();
    const goal = await u.api.goal.create({
      name: "Vacances",
      targetAmount: "12000",
      targetDate: "2027-12-31",
      accountId: u.livret,
    });
    // Création fixée au 1er janvier 2026 : à mi-parcours environ, 5 000 € < 5 800 € attendus.
    await db
      .update(schema.savingsGoal)
      .set({ createdAt: new Date("2026-01-01T12:00:00Z") })
      .where(eq(schema.savingsGoal.id, goal.id));
    expect((await u.api.goal.get({ id: goal.id })).status).toBe("behind");
    // 5 000 € sur 9 000 € : au-dessus de la droite, mais au rythme récent la cible ne serait
    // atteinte qu'en février 2028, après la date : en retard (G6).
    await u.api.goal.update({ id: goal.id, targetAmount: "9000" });
    expect((await u.api.goal.get({ id: goal.id })).status).toBe("behind");
    await u.api.goal.update({ id: goal.id, targetAmount: "7000" });
    expect((await u.api.goal.get({ id: goal.id })).status).toBe("ahead");
    const open = await u.api.goal.update({ id: goal.id, targetAmount: "9000", targetDate: null });
    expect(open).toMatchObject({
      status: "no_deadline",
      monthlyEffort: null,
      remaining: 400000n,
      estimatedMonth: "2028-02",
    });

    await expect(
      u.api.goal.create({ name: "Passé", targetAmount: "10", targetDate: "2026-12-17" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      u.api.goal.create({ name: "Zéro", targetAmount: "0", accountId: u.livret }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("montant saisi sans compte ; une seule source", async () => {
    const u = await newUser();
    const manual = await u.api.goal.create({
      name: "Cadeau",
      targetAmount: "600",
      targetDate: "2027-03-15",
      manualAmount: "150",
    });
    expect(manual).toMatchObject({
      source: "manual",
      saved: 15000n,
      // 450 € sur 3 mois (janvier à mars).
      monthlyEffort: 15000n,
      estimatedMonth: null,
      forecastSaved: null,
      averageMonthlySavings: null,
    });
    await expect(
      u.api.goal.create({
        name: "Les deux",
        targetAmount: "100",
        accountId: u.livret,
        manualAmount: "10",
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    // Lier un compte efface le montant saisi ; ensuite, saisir un montant seul est refusé.
    const linked = await u.api.goal.update({ id: manual.id, accountId: u.livret });
    expect(linked).toMatchObject({ source: "account", manualAmount: null, saved: 60000n });
    await expect(u.api.goal.update({ id: manual.id, manualAmount: "20" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    const unlinked = await u.api.goal.update({
      id: manual.id,
      accountId: null,
      manualAmount: "20",
    });
    expect(unlinked).toMatchObject({ source: "manual", saved: 2000n });
  });

  it("compte archivé : progression nulle et signalée, plus de nouvel objectif dessus", async () => {
    const u = await twoGoals();
    await u.api.account.archive({ id: u.livret });
    const { goals, accounts } = await u.api.goal.list();
    for (const g of goals) {
      expect(g).toMatchObject({ saved: 0n, accountUnavailable: true, estimatedMonth: null });
    }
    expect(accounts).toEqual([]);
    await expect(
      u.api.goal.create({ name: "Autre", targetAmount: "10", accountId: u.livret }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(u.api.goal.suggestRecurring({ id: u.voiture.id })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    // Le formulaire complet renvoie le même compte archivé : renommer reste possible.
    const renamed = await u.api.goal.update({
      id: u.voiture.id,
      name: "Voiture neuve",
      accountId: u.livret,
    });
    expect(renamed.name).toBe("Voiture neuve");
  });

  it("modèle de virement récurrent accepté tel quel par recurring.create ; prévision fin de mois", async () => {
    const u = await twoGoals();
    const suggestion = await u.api.goal.suggestRecurring({ id: u.voiture.id });
    expect(suggestion).toEqual({
      rule: { freq: "MONTHLY", interval: 1, byMonthDay: 1 },
      startDate: "2027-01-01",
      endDate: "2027-06-30",
      autoPost: false,
      template: {
        type: "transfer",
        fromAccountId: u.courant,
        toAccountId: u.livret,
        amount: 33334n,
        label: "Épargne : Voiture",
      },
    });
    // Ne crée rien par lui-même.
    expect(await u.api.recurring.list()).toEqual([]);
    const rule = await u.api.recurring.create(suggestion);
    expect(rule.description).toBe("Tous les mois le 1er");
    const occurrences = await db
      .select()
      .from(schema.transaction)
      .where(eq(schema.transaction.recurringRuleId, rule.id));
    // Échéances prévues (janvier) : ni solde réel ni progression réelle modifiés.
    expect(occurrences.length).toBeGreaterThan(0);
    expect((await u.api.goal.get({ id: u.voiture.id })).saved).toBe(200000n);

    // Échéance de décembre : seule la progression prévue fin de mois augmente.
    await u.api.recurring.create({
      rule: { freq: "MONTHLY", byMonthDay: 28 },
      startDate: "2026-12-28",
      template: {
        type: "transfer",
        fromAccountId: u.courant,
        toAccountId: u.livret,
        amount: "100",
      },
    });
    expect(await u.api.goal.get({ id: u.voiture.id })).toMatchObject({
      saved: 200000n,
      forecastSaved: 210000n,
    });

    await expect(u.api.goal.suggestRecurring({ id: u.urgence.id })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      u.api.goal.suggestRecurring({ id: u.voiture.id, fromAccountId: u.livret }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("isolation entre utilisateurs", async () => {
    const alice = await twoGoals();
    const bob = await newUser();
    expect((await bob.api.goal.list({ includeArchived: true })).goals).toEqual([]);
    const id = alice.voiture.id;
    for (const call of [
      () => bob.api.goal.get({ id }),
      () => bob.api.goal.update({ id, name: "Piratée" }),
      () => bob.api.goal.archive({ id }),
      () => bob.api.goal.complete({ id }),
      () => bob.api.goal.delete({ id }),
      () => bob.api.goal.reorder({ ids: [id] }),
      () => bob.api.goal.suggestRecurring({ id }),
      () => bob.api.goal.create({ name: "X", targetAmount: "10", accountId: alice.livret }),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "NOT_FOUND" });
    }
    const project = await alice.api.project.create({
      name: "Vacances",
      target: "800",
      startDate: "2026-12-01",
    });
    await expect(
      bob.api.goal.create({ name: "X", targetAmount: "10", projectId: project.id }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Bob ne partage pas le livret d'Alice : le sien finance son propre objectif.
    const own = await bob.api.goal.create({
      name: "B",
      targetAmount: "6000",
      accountId: bob.livret,
    });
    expect(own.saved).toBe(500000n);
    expect((await alice.api.goal.get({ id })).name).toBe("Voiture");

    const linked = await alice.api.goal.update({ id, projectId: project.id });
    expect(linked.projectName).toBe("Vacances");
  });

  it("suppression logique ; objectifs et transferts n'altèrent pas les statistiques", async () => {
    const u = await newUser();
    const before = await u.api.stats.month({ month: "2026-11" });
    // Les transferts vers le livret sont de l'épargne, jamais des dépenses ni des revenus.
    expect(before).toMatchObject({ income: 0n, expense: 0n, savings: 30000n });
    const netWorth = await u.api.account.netWorth();
    const goal = await u.api.goal.create({ name: "G", targetAmount: "1000", accountId: u.livret });
    await u.api.goal.complete({ id: goal.id });
    expect(await u.api.stats.month({ month: "2026-11" })).toEqual(before);
    expect(await u.api.account.netWorth()).toEqual(netWorth);
    expect(await u.api.account.forecast({ month: "2026-12" })).toMatchObject({
      total: { currentBalance: netWorth.total },
    });

    expect(await u.api.goal.delete({ id: goal.id })).toEqual({ id: goal.id, deleted: true });
    expect((await u.api.goal.list({ includeArchived: true })).goals).toEqual([]);
    await expect(u.api.goal.get({ id: goal.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(u.api.goal.delete({ id: goal.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
