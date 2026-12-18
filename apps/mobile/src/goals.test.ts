import { describe, expect, it } from "vitest";
import {
  activeGoals,
  goalAccessibilityLabel,
  goalEffortText,
  goalEstimateText,
  goalPercent,
  goalProgressText,
  goalStatusText,
  goalStatusTone,
} from "./goals";

const NNBSP = /\u202f|\u00a0/g;
const plain = (s: string | null | undefined) => s?.replace(NNBSP, " ") ?? s;

const base = {
  name: "Voyage au Japon",
  saved: 120_000n,
  targetAmount: 400_000n,
  progressBp: 3_000n,
  status: "ahead" as const,
  monthlyEffort: 8_500n,
  targetDate: "2027-06-30",
  estimatedMonth: "2027-04",
  accountName: "Livret A",
  accountUnavailable: false,
};

describe("goalStatusText / goalStatusTone", () => {
  it("traduit chaque statut", () => {
    expect(goalStatusText("ahead")).toBe("En avance");
    expect(goalStatusText("behind")).toBe("En retard");
    expect(goalStatusText("reached")).toBe("Atteint");
    expect(goalStatusText("no_deadline")).toBe("Sans échéance");
    expect(goalStatusText("archived")).toBe("Archivé");
  });
  it("associe un ton", () => {
    expect(goalStatusTone("reached")).toBe("success");
    expect(goalStatusTone("ahead")).toBe("primary");
    expect(goalStatusTone("behind")).toBe("warning");
    expect(goalStatusTone("no_deadline")).toBe("neutral");
  });
});

describe("goalPercent", () => {
  it("arrondit par défaut et ne descend pas sous 0", () => {
    expect(goalPercent(9_999n)).toBe(99n);
    expect(goalPercent(10_000n)).toBe(100n);
    expect(goalPercent(12_345n)).toBe(123n);
    expect(goalPercent(0n)).toBe(0n);
    expect(goalPercent(-5n)).toBe(0n);
  });
});

describe("goalProgressText", () => {
  it("« X € sur Y € »", () => {
    expect(plain(goalProgressText(base))).toBe("1 200,00 € sur 4 000,00 €");
  });
});

describe("goalEffortText", () => {
  it("effort mensuel jusqu'au mois de la date cible", () => {
    expect(plain(goalEffortText(base))).toBe("85,00 € par mois jusqu'en juin 2027");
  });
  it("rien sans échéance, si atteint ou sans date", () => {
    expect(goalEffortText({ monthlyEffort: null, targetDate: null })).toBeNull();
    expect(goalEffortText({ monthlyEffort: 0n, targetDate: "2027-06-30" })).toBeNull();
    expect(goalEffortText({ monthlyEffort: 100n, targetDate: null })).toBeNull();
  });
});

describe("goalEstimateText", () => {
  it("formate le mois estimé", () => {
    expect(goalEstimateText("2027-04")).toBe(
      "Atteinte estimée en avril 2027, au rythme de ton épargne récente",
    );
    expect(goalEstimateText("2028-01")).toBe(
      "Atteinte estimée en janvier 2028, au rythme de ton épargne récente",
    );
  });
  it("null sans estimation ou si le mois est invalide", () => {
    expect(goalEstimateText(null)).toBeNull();
    expect(goalEstimateText("2027-13")).toBeNull();
    expect(goalEstimateText("")).toBeNull();
  });
});

describe("activeGoals", () => {
  it("ne garde que les objectifs actifs, dans l'ordre reçu", () => {
    const goals = [
      { id: "a", state: "active" as const },
      { id: "b", state: "completed" as const },
      { id: "c", state: "archived" as const },
      { id: "d", state: "active" as const },
    ];
    expect(activeGoals(goals).map((g) => g.id)).toEqual(["a", "d"]);
  });
});

describe("goalAccessibilityLabel", () => {
  it("donne toutes les informations", () => {
    expect(plain(goalAccessibilityLabel(base))).toBe(
      "Objectif Voyage au Japon : 1 200,00 € sur 4 000,00 €, En avance, " +
        "85,00 € par mois jusqu'en juin 2027, atteinte estimée en avril 2027, au rythme de ton épargne récente, compte lié : Livret A",
    );
  });
  it("objectif atteint, sans échéance ni compte", () => {
    expect(
      plain(
        goalAccessibilityLabel({
          ...base,
          saved: 400_000n,
          progressBp: 10_000n,
          status: "reached",
          monthlyEffort: null,
          targetDate: null,
          estimatedMonth: null,
          accountName: null,
        }),
      ),
    ).toBe(
      "Objectif Voyage au Japon : 4 000,00 € sur 4 000,00 €, Atteint, montant saisi à la main",
    );
  });
  it("signale un compte indisponible", () => {
    expect(goalAccessibilityLabel({ ...base, accountUnavailable: true })).toMatch(
      /compte lié indisponible$/,
    );
  });
});
