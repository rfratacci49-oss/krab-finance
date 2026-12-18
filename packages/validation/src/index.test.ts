import { describe, expect, it } from "vitest";
import {
  MAX_AMOUNT_CENTS,
  accountCreateInput,
  categoryRecentInput,
  goalCreateInput,
  goalReorderInput,
  goalUpdateInput,
  moneyInput,
  positiveMoneyInput,
  recurrenceRuleInput,
  recurringRuleCreateInput,
  transactionListInput,
  transactionUpdateInput,
} from "./index";

describe("moneyInput", () => {
  it("convertit la saisie en centimes", () => {
    expect(moneyInput.parse("1 234,56")).toBe(123456n);
  });
  it("rejette une saisie invalide", () => {
    expect(moneyInput.safeParse("12,345").success).toBe(false);
  });
  it("rejette zéro quand un montant positif est requis", () => {
    expect(positiveMoneyInput.safeParse("0").success).toBe(false);
  });
  it("plafonne les montants à 999 999 999,99 € (texte et bigint, dans les deux sens)", () => {
    expect(moneyInput.parse("999 999 999,99")).toBe(MAX_AMOUNT_CENTS);
    expect(moneyInput.parse(-MAX_AMOUNT_CENTS)).toBe(-MAX_AMOUNT_CENTS);
    expect(moneyInput.safeParse("1 000 000 000").success).toBe(false);
    expect(moneyInput.safeParse(MAX_AMOUNT_CENTS + 1n).success).toBe(false);
    expect(moneyInput.safeParse(-MAX_AMOUNT_CENTS - 1n).success).toBe(false);
    expect(moneyInput.safeParse(2n ** 70n).success).toBe(false);
  });
  it("refuse un texte de montant trop long sans l'analyser", () => {
    expect(moneyInput.safeParse("1".repeat(33)).success).toBe(false);
    expect(moneyInput.safeParse("9".repeat(4_000_000)).success).toBe(false);
  });
});

describe("transactionListInput", () => {
  it("borne offset et types", () => {
    expect(transactionListInput.safeParse({ offset: 100_000 }).success).toBe(true);
    expect(transactionListInput.safeParse({ offset: 100_001 }).success).toBe(false);
    expect(
      transactionListInput.safeParse({ types: Array.from({ length: 6 }, () => "expense") }).success,
    ).toBe(false);
  });
});

describe("accountCreateInput", () => {
  it("valide un compte", () => {
    const r = accountCreateInput.parse({
      name: " Livret A ",
      type: "savings_regulated",
      initialBalance: "1500",
      openingDate: "2026-01-01",
    });
    expect(r.name).toBe("Livret A");
    expect(r.initialBalance).toBe(150000n);
  });
  it("refuse un nom vide", () => {
    expect(
      accountCreateInput.safeParse({ name: "", type: "checking", openingDate: "2026-01-01" })
        .success,
    ).toBe(false);
  });
});

describe("transactionUpdateInput.expectedUpdatedAt", () => {
  const base = {
    id: "0190a000-0000-7000-8000-000000000001",
    type: "expense",
    accountId: "0190a000-0000-7000-8000-000000000002",
    amount: "10",
    date: "2026-01-05",
    label: "Pain",
  };
  it("accepte une Date ou une chaîne ISO avec fuseau", () => {
    const d = new Date("2026-01-05T10:00:00.123Z");
    expect(
      transactionUpdateInput.parse({ ...base, expectedUpdatedAt: d }).expectedUpdatedAt,
    ).toEqual(d);
    expect(
      transactionUpdateInput.parse({ ...base, expectedUpdatedAt: "2026-01-05T10:00:00.123Z" })
        .expectedUpdatedAt,
    ).toEqual(d);
  });
  it("reste facultatif et refuse un horodatage invalide", () => {
    expect(transactionUpdateInput.parse(base).expectedUpdatedAt).toBeUndefined();
    expect(transactionUpdateInput.safeParse({ ...base, expectedUpdatedAt: "hier" }).success).toBe(
      false,
    );
  });
});

describe("categoryRecentInput", () => {
  it("limite à 6 par défaut et 20 au plus", () => {
    expect(categoryRecentInput.parse({ kind: "expense" }).limit).toBe(6);
    expect(categoryRecentInput.safeParse({ kind: "expense", limit: 21 }).success).toBe(false);
    expect(categoryRecentInput.safeParse({ kind: "transfer" }).success).toBe(false);
  });
});

describe("récurrences", () => {
  const id = "0190c5d4-7f00-7000-8000-000000000001";
  const id2 = "0190c5d4-7f00-7000-8000-000000000002";
  it("normalise la règle", () => {
    expect(recurrenceRuleInput.parse({ freq: "WEEKLY", byDay: ["FR", "MO", "FR"] })).toEqual({
      freq: "WEEKLY",
      interval: 1,
      byDay: ["MO", "FR"],
    });
  });
  it("refuse les combinaisons invalides avec un message en français", () => {
    const r = recurrenceRuleInput.safeParse({ freq: "MONTHLY", byMonthDay: 0 });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe("Jour du mois invalide (1 à 31, ou dernier jour)");
    expect(recurrenceRuleInput.safeParse({ freq: "YEARLY", byDay: ["MO"] }).success).toBe(false);
  });
  it("modèle d'opération ou de transfert, montants en centimes", () => {
    const op = recurringRuleCreateInput.parse({
      rule: { freq: "MONTHLY", byMonthDay: 5 },
      startDate: "2026-01-01",
      template: { type: "expense", accountId: id, amount: "540", label: "Loyer" },
    });
    expect(op.template.amount).toBe(54000n);
    expect(op.autoPost).toBe(false);
    const tr = recurringRuleCreateInput.parse({
      rule: { freq: "MONTHLY", byMonthDay: -1 },
      startDate: "2026-01-01",
      template: { type: "transfer", fromAccountId: id, toAccountId: id2, amount: "100" },
    });
    expect(tr.template).toMatchObject({
      type: "transfer",
      label: "Virement interne",
      amount: 10000n,
    });
    expect(
      recurringRuleCreateInput.safeParse({
        rule: { freq: "MONTHLY" },
        startDate: "2026-01-01",
        template: { type: "refund", accountId: id, amount: "1", label: "x" },
      }).success,
    ).toBe(false);
  });
});

describe("objectifs d'épargne", () => {
  const goalId = "0192f0c4-7f6e-7a3b-8c1d-2e3f4a5b6c7d";
  it("montants en centimes, cible strictement positive", () => {
    const g = goalCreateInput.parse({
      name: " Voiture ",
      targetAmount: "4 000",
      manualAmount: "0",
    });
    expect(g).toMatchObject({ name: "Voiture", targetAmount: 400000n, manualAmount: 0n });
    expect(goalCreateInput.safeParse({ name: "X", targetAmount: "0" }).success).toBe(false);
    expect(
      goalCreateInput.safeParse({ name: "X", targetAmount: "1", manualAmount: "-1" }).success,
    ).toBe(false);
  });
  it("compte lié OU montant saisi, pas les deux", () => {
    const r = goalCreateInput.safeParse({
      name: "X",
      targetAmount: "1",
      accountId: goalId,
      manualAmount: "1",
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["manualAmount"]);
    expect(
      goalUpdateInput.safeParse({ id: goalId, accountId: null, manualAmount: "1" }).success,
    ).toBe(true);
  });
  it("réordonnancement sans doublon", () => {
    expect(goalReorderInput.safeParse({ ids: [goalId, goalId] }).success).toBe(false);
    expect(goalReorderInput.safeParse({ ids: [] }).success).toBe(false);
  });
});
