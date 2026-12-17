import { describe, expect, it } from "vitest";
import { addMonths, isInMonth, monthKeyOf, monthRange, previousMonth } from "./period";

describe("périodes", () => {
  it("le mois commence le 1er", () => {
    expect(monthRange("2026-01")).toEqual({ start: "2026-01-01", endExclusive: "2026-02-01" });
  });
  it("passe l'année", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(previousMonth("2026-01")).toBe("2025-12");
    expect(addMonths("2026-03", -15)).toBe("2024-12");
  });
  it("une dépense du 31/01 saisie le 02/02 compte en janvier", () => {
    expect(monthKeyOf("2026-01-31")).toBe("2026-01");
    expect(isInMonth("2026-01-31", "2026-01")).toBe(true);
    expect(isInMonth("2026-02-01", "2026-01")).toBe(false);
  });
  it("refuse les mois invalides", () => {
    expect(() => monthRange("2026-13")).toThrow();
  });
});
