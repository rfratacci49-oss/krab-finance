import { describe, expect, it } from "vitest";
import { accountCreateInput, moneyInput, positiveMoneyInput } from "./index";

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
