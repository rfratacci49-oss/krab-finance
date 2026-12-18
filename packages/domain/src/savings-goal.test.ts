import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { monthsBetween } from "./period";
import { daysBetween } from "./recurrence";
import {
  type AccountFunding,
  type GoalFigures,
  allocateByPriority,
  ceilDiv,
  computeGoals,
  estimateReachMonth,
  goalStatus,
  monthlyEffort,
  monthsLeft,
} from "./savings-goal";

const cents = fc.bigInt({ min: -(10n ** 11n), max: 10n ** 11n });
const target = fc.bigInt({ min: 1n, max: 10n ** 11n });

describe("allocateByPriority", () => {
  it("remplit le premier, le reste passe au suivant", () => {
    expect(allocateByPriority(500000n, [300000n, 400000n, 100000n])).toEqual([
      300000n,
      200000n,
      0n,
    ]);
    expect(allocateByPriority(-100n, [1000n])).toEqual([0n]);
    expect(allocateByPriority(2000n, [1000n, 500n])).toEqual([1000n, 500n]);
  });

  it("Σ parts ≤ solde positif, parts ∈ [0, cible], ordre de priorité respecté", () => {
    fc.assert(
      fc.property(cents, fc.array(target, { maxLength: 12 }), (balance, targets) => {
        const shares = allocateByPriority(balance, targets);
        const pool = balance > 0n ? balance : 0n;
        const total = shares.reduce((a, b) => a + b, 0n);
        expect(total <= pool).toBe(true);
        shares.forEach((s, i) => {
          expect(s >= 0n && s <= targets[i]!).toBe(true);
          // Une part non nulle implique que toutes les précédentes sont pleines.
          if (s > 0n) for (let j = 0; j < i; j++) expect(shares[j]).toBe(targets[j]);
        });
        // Rien n'est laissé de côté tant qu'une cible n'est pas pleine.
        const sumTargets = targets.reduce((a, b) => a + b, 0n);
        expect(total).toBe(pool < sumTargets ? pool : sumTargets);
      }),
    );
  });
});

describe("effort mensuel", () => {
  it("arrondi au centime supérieur", () => {
    expect(ceilDiv(1000n, 3n)).toBe(334n);
    expect(ceilDiv(999n, 3n)).toBe(333n);
    expect(ceilDiv(-5n, 3n)).toBe(0n);
    // 18/12/2026 → 30/06/2027 : 6 versements (janvier à juin).
    expect(monthsLeft("2026-12-18", "2027-06-30")).toBe(6);
    expect(monthlyEffort(100000n, 0n, "2027-06-30", "2026-12-18")).toBe(16667n);
    // Échéance ce mois-ci ou passée : tout le reste maintenant.
    expect(monthlyEffort(100000n, 40000n, "2026-12-31", "2026-12-18")).toBe(60000n);
    expect(monthlyEffort(100000n, 40000n, "2026-01-31", "2026-12-18")).toBe(60000n);
    expect(monthlyEffort(100000n, 100000n, "2027-06-30", "2026-12-18")).toBe(0n);
    expect(monthlyEffort(100000n, 0n, null, "2026-12-18")).toBeNull();
  });

  it("effort × mois restants couvre le reste, à moins d'un centime par mois près", () => {
    fc.assert(
      fc.property(
        target,
        fc.bigInt({ min: 0n, max: 10n ** 11n }),
        fc.integer({ min: 0, max: 240 }),
        (t, saved, months) => {
          const targetDate = `${2027 + Math.floor(months / 12)}-${String((months % 12) + 1).padStart(2, "0")}-15`;
          const effort = monthlyEffort(t, saved, targetDate, "2026-12-18")!;
          const n = BigInt(monthsLeft("2026-12-18", targetDate));
          const rest = t > saved ? t - saved : 0n;
          expect(effort >= 0n).toBe(true);
          expect(effort * n >= rest).toBe(true);
          expect(effort * n - rest < n).toBe(true);
        },
      ),
    );
  });
});

describe("statut", () => {
  const base = { target: 120000n, startDate: "2026-01-01", targetDate: "2026-12-31" };
  it("atteint, en avance, en retard, sans échéance", () => {
    expect(goalStatus({ ...base, saved: 120000n, today: "2026-02-01" })).toBe("reached");
    expect(goalStatus({ ...base, targetDate: null, saved: 0n, today: "2026-02-01" })).toBe(
      "no_deadline",
    );
    // Mi-parcours (1er juillet ≈ 181/364 jours) : 60 000 attendus environ.
    expect(goalStatus({ ...base, saved: 60000n, today: "2026-07-01" })).toBe("ahead");
    expect(goalStatus({ ...base, saved: 50000n, today: "2026-07-01" })).toBe("behind");
    expect(goalStatus({ ...base, saved: 119999n, today: "2027-01-01" })).toBe("behind");
    expect(goalStatus({ ...base, saved: 0n, today: "2026-01-01" })).toBe("ahead");
  });
  it("en retard si, au rythme actuel, l'objectif sera atteint après la date cible", () => {
    const mid = { ...base, saved: 60000n, today: "2026-07-01" };
    expect(goalStatus({ ...mid, estimatedMonth: "2026-12" })).toBe("ahead");
    expect(goalStatus({ ...mid, estimatedMonth: "2027-01" })).toBe("behind");
    expect(goalStatus({ ...mid, estimatedMonth: null })).toBe("ahead");
  });
});

describe("date estimée", () => {
  it("d'après l'épargne moyenne des 3 derniers mois", () => {
    // Manque 1 000 €, 300 € épargnés en 3 mois (100 €/mois) → 10 mois.
    expect(estimateReachMonth(100000n, 30000n, "2026-12-18")).toBe("2027-10");
    expect(estimateReachMonth(100001n, 30000n, "2026-12-18")).toBe("2027-11");
    expect(estimateReachMonth(0n, 30000n, "2026-12-18")).toBeNull();
    expect(estimateReachMonth(100000n, 0n, "2026-12-18")).toBeNull();
    expect(estimateReachMonth(100000n, -500n, "2026-12-18")).toBeNull();
    expect(estimateReachMonth(10n ** 11n, 3n, "2026-12-18")).toBeNull();
  });
});

describe("computeGoals", () => {
  const today = "2026-12-18";
  const goal = (over: Partial<GoalFigures> & { id: string }): GoalFigures => ({
    targetAmount: 100000n,
    targetDate: null,
    startDate: "2026-06-01",
    accountId: "livret",
    manualAmount: null,
    priority: 0,
    state: "active",
    ...over,
  });
  const funding = (balance: bigint | null, saved = 0n, forecast: bigint | null = null) =>
    new Map<string, AccountFunding>([
      ["livret", { balance, savedOverWindow: saved, forecastBalance: forecast }],
    ]);

  it("répartit par priorité, sans double comptage, et estime d'après les cibles prioritaires", () => {
    const res = computeGoals(
      [
        goal({ id: "voiture", priority: 1, targetAmount: 400000n }),
        goal({ id: "urgence", priority: 0, targetAmount: 300000n }),
      ],
      funding(500000n, 60000n, 520000n),
      today,
    );
    expect(res.get("urgence")).toMatchObject({ saved: 300000n, remaining: 0n, status: "reached" });
    expect(res.get("voiture")).toMatchObject({
      saved: 200000n,
      remaining: 200000n,
      progressBp: 5000n,
      averageMonthlySavings: 20000n,
      // Manque 700 000 − 500 000 = 200 000 à 20 000 €/mois → 10 mois.
      estimatedMonth: "2027-10",
      forecastSaved: 220000n,
    });
  });

  it("terminés et archivés hors répartition ; montant saisi sans compte", () => {
    const res = computeGoals(
      [
        goal({ id: "fini", priority: 0, state: "completed" }),
        goal({ id: "archive", priority: 1, state: "archived" }),
        goal({ id: "actif", priority: 2 }),
        goal({ id: "manuel", accountId: null, manualAmount: 25000n, targetDate: "2027-06-30" }),
      ],
      funding(80000n),
      today,
    );
    expect(res.get("fini")).toMatchObject({ saved: 100000n, status: "reached" });
    expect(res.get("archive")).toMatchObject({ saved: 0n, status: "archived" });
    expect(res.get("actif")).toMatchObject({ saved: 80000n, estimatedMonth: null });
    expect(res.get("manuel")).toMatchObject({
      source: "manual",
      saved: 25000n,
      monthlyEffort: 12500n,
      averageMonthlySavings: null,
      forecastSaved: null,
    });
  });

  it("compte indisponible : progression nulle, signalée", () => {
    const res = computeGoals([goal({ id: "g" })], funding(null, 30000n), today);
    expect(res.get("g")).toMatchObject({
      saved: 0n,
      accountUnavailable: true,
      estimatedMonth: null,
    });
  });

  it("propriété : Σ des parts d'un compte ≤ solde, jamais négatives", () => {
    fc.assert(
      fc.property(
        cents,
        fc.array(
          fc.record({
            targetAmount: target,
            priority: fc.integer({ min: 0, max: 5 }),
            state: fc.constantFrom("active", "completed", "archived") as fc.Arbitrary<
              GoalFigures["state"]
            >,
          }),
          { maxLength: 10 },
        ),
        (balance, specs) => {
          const goals = specs.map((s, i) => goal({ id: `g${i}`, ...s }));
          const res = computeGoals(goals, funding(balance, 1000n, balance), today);
          const active = goals.filter((g) => g.state === "active");
          const total = active.reduce((a, g) => a + res.get(g.id)!.saved, 0n);
          expect(total <= (balance > 0n ? balance : 0n)).toBe(true);
          for (const g of goals) {
            const p = res.get(g.id)!;
            expect(p.saved >= 0n && p.remaining >= 0n).toBe(true);
            expect(p.saved + p.remaining).toBe(g.targetAmount);
          }
        },
      ),
    );
  });
});

describe("helpers de dates", () => {
  it("daysBetween et monthsBetween", () => {
    expect(daysBetween("2026-01-01", "2026-12-31")).toBe(364);
    expect(daysBetween("2026-03-01", "2026-02-28")).toBe(-1);
    expect(monthsBetween("2026-12", "2027-06")).toBe(6);
    expect(monthsBetween("2027-06", "2026-12")).toBe(-6);
  });
});
