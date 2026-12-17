import { describe, expect, it } from "vitest";
import { parseMoney as m } from "./money";
import { budgetLineState, monthlyPlan } from "./budget";

describe("ligne de budget", () => {
  it("restant et % consommé", () => {
    expect(budgetLineState({ planned: m("250"), consumed: m("125") })).toEqual({
      available: 25000n,
      remaining: 12500n,
      consumedBp: 5000n,
      status: "ok",
    });
  });
  it("alerte à 80 %", () => {
    expect(budgetLineState({ planned: m("200"), consumed: m("160") }).status).toBe("warning");
  });
  it("dépassement", () => {
    const s = budgetLineState({ planned: m("100"), consumed: m("120,50") });
    expect(s.status).toBe("over");
    expect(s.remaining).toBe(-2050n);
  });
  it("report négatif (dépassement reporté) qui rend le disponible négatif", () => {
    const s = budgetLineState({ planned: m("50"), consumed: m("0"), carryOver: m("-80") });
    expect(s.available).toBe(-3000n);
    expect(s.remaining).toBe(-3000n);
    expect(s.status).toBe("over");
  });
  it("report du reliquat", () => {
    expect(
      budgetLineState({ planned: m("100"), consumed: m("50"), carryOver: m("30") }).remaining,
    ).toBe(8000n);
  });
});

describe("plan mensuel — exemple du fichier Excel (janvier)", () => {
  const revenus = [m("1250"), m("200"), m("100"), m("90")].reduce((a, b) => a + b);
  const chargesFixes = [m("540"), m("100"), m("36"), m("25"), m("21,98"), m("122")].reduce(
    (a, b) => a + b,
  );
  const enveloppes = [m("260"), m("200"), m("100"), m("100"), m("100")].reduce((a, b) => a + b);

  it("reste à vivre = 795,02 € et reste à affecter = 35,02 €", () => {
    const plan = monthlyPlan({
      expectedIncome: revenus,
      fixedCharges: chargesFixes,
      allocated: chargesFixes + enveloppes,
    });
    expect(plan.resteAVivre).toBe(m("795,02"));
    expect(plan.resteAAffecter).toBe(m("35,02"));
  });
});
