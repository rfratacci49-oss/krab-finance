import { describe, expect, it } from "vitest";
import {
  accountCreateInput,
  categoryRecentInput,
  moneyInput,
  positiveMoneyInput,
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
