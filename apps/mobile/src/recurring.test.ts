import { describe, expect, it } from "vitest";
import { occurrenceState, occurrenceStatusText, sortOccurrences } from "./recurring";

const occ = (
  label: string,
  date: string,
  status: "planned" | "pending" | "cleared",
  overdue = false,
) => ({
  label,
  date,
  status,
  overdue,
});

describe("sortOccurrences", () => {
  it("met les échéances en retard puis à venir avant les validées", () => {
    const items = [
      occ("Salaire", "2026-12-01", "cleared"),
      occ("Netflix", "2026-12-20", "planned"),
      occ("Loyer", "2026-12-05", "planned", true),
      occ("EDF", "2026-12-10", "planned"),
      occ("Assurance", "2026-12-02", "planned", true),
      occ("Box", "2026-12-03", "pending"),
    ];
    expect(sortOccurrences(items).map((o) => o.label)).toEqual([
      "Assurance",
      "Loyer",
      "EDF",
      "Netflix",
      "Salaire",
      "Box",
    ]);
  });

  it("départage par libellé à date égale et ne modifie pas la liste reçue", () => {
    const items = [occ("Spotify", "2026-12-10", "planned"), occ("Deezer", "2026-12-10", "planned")];
    expect(sortOccurrences(items).map((o) => o.label)).toEqual(["Deezer", "Spotify"]);
    expect(items[0]?.label).toBe("Spotify");
  });
});

describe("occurrenceState / occurrenceStatusText", () => {
  it("distingue en retard, prévue et validée", () => {
    expect(occurrenceState(occ("A", "2026-12-02", "planned", true))).toBe("overdue");
    expect(occurrenceState(occ("A", "2026-12-20", "planned"))).toBe("planned");
    expect(occurrenceState(occ("A", "2026-12-02", "cleared"))).toBe("confirmed");
    expect(occurrenceState(occ("A", "2026-12-02", "pending"))).toBe("confirmed");
    expect(occurrenceStatusText(occ("A", "2026-12-02", "planned", true))).toBe(
      "En retard · prévue le 2 décembre 2026",
    );
    expect(occurrenceStatusText(occ("A", "2026-12-01", "planned"))).toBe(
      "Prévue le 1er décembre 2026",
    );
    expect(occurrenceStatusText(occ("A", "2026-12-05", "cleared"))).toBe(
      "Validée · 5 décembre 2026",
    );
  });
});
