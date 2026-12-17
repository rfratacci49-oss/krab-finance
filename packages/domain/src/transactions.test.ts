import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allocate } from "./money";
import {
  SplitError,
  assertValidSplits,
  expenseByCategory,
  periodTotals,
  signedAmount,
  type StatTransaction,
} from "./transactions";

describe("ventilations", () => {
  it("accepte une ventilation unique", () => {
    expect(() => assertValidSplits(-1250n, [{ amount: -1250n }])).not.toThrow();
  });
  it("refuse une somme différente du montant", () => {
    expect(() => assertValidSplits(-1000n, [{ amount: -600n }, { amount: -300n }])).toThrow(
      SplitError,
    );
  });
  it("refuse un signe mélangé", () => {
    expect(() => assertValidSplits(-1000n, [{ amount: -1100n }, { amount: 100n }])).toThrow(
      SplitError,
    );
  });
  it("propriété : une ventilation produite par allocate est toujours valide", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 10n ** 9n }),
        fc.integer({ min: 1, max: 8 }),
        (amount, n) => {
          fc.pre(amount >= BigInt(n));
          const parts = allocate(-amount, Array(n).fill(1));
          expect(() =>
            assertValidSplits(
              -amount,
              parts.map((a) => ({ amount: a })),
            ),
          ).not.toThrow();
        },
      ),
    );
  });
});

describe("signedAmount", () => {
  it("une dépense est négative, un revenu positif", () => {
    expect(signedAmount("expense", 100n)).toBe(-100n);
    expect(signedAmount("income", 100n)).toBe(100n);
  });
  it("refuse zéro", () => expect(() => signedAmount("expense", 0n)).toThrow());
});

describe("statistiques sans double comptabilisation", () => {
  const month: StatTransaction[] = [
    { type: "income", splits: [{ amount: 125000n, categoryId: "salaire" }] },
    { type: "expense", splits: [{ amount: -54000n, categoryId: "logement" }] },
    // ticket de supermarché ventilé : courses + vacances (projet)
    {
      type: "expense",
      splits: [
        { amount: -6000n, categoryId: "courses" },
        { amount: -4000n, categoryId: "vacances", projectId: "projet-vacances" },
      ],
    },
    // transfert vers le livret : deux jambes, neutres
    { type: "transfer", splits: [{ amount: -10000n }] },
    { type: "transfer", splits: [{ amount: 10000n }] },
    // ajustement de solde : neutre
    { type: "adjustment", splits: [{ amount: -250n }] },
    // remboursement partiel des courses
    { type: "refund", splits: [{ amount: 1000n, categoryId: "courses" }] },
  ];

  it("transferts et ajustements ne sont ni revenus ni dépenses", () => {
    expect(periodTotals(month)).toEqual({
      income: 125000n,
      expense: 63000n,
      savingsCapacity: 62000n,
    });
  });

  it("une dépense affectée à un projet n'est comptée qu'une fois", () => {
    const byCat = expenseByCategory(month);
    expect(byCat.get("courses")).toBe(5000n);
    expect(byCat.get("vacances")).toBe(4000n);
    const total = [...byCat.values()].reduce((a, b) => a + b, 0n);
    expect(total).toBe(periodTotals(month).expense);
  });
});
