import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  addDays,
  currentMonth,
  formatDate,
  formatDayHeader,
  formatMonth,
  formatShortDate,
  isValidIsoDate,
  todayIso,
} from "./dates";

/** Date ISO valide entre 1970 et 2100. */
const isoDate = fc
  .date({
    min: new Date(Date.UTC(1970, 0, 1)),
    max: new Date(Date.UTC(2100, 11, 31)),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));

describe("todayIso / currentMonth", () => {
  it("utilise la date locale de l'appareil", () => {
    const now = new Date(2026, 0, 5, 23, 59);
    expect(todayIso(now)).toBe("2026-01-05");
    expect(currentMonth(now)).toBe("2026-01");
  });
  it("juste après minuit, c'est déjà le lendemain", () => {
    expect(todayIso(new Date(2026, 11, 31, 0, 1))).toBe("2026-12-31");
    expect(todayIso(new Date(2027, 0, 1, 0, 0))).toBe("2027-01-01");
  });
});

describe("addDays", () => {
  it.each([
    ["2026-12-18", 1, "2026-12-19"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2027-01-01", -1, "2026-12-31"],
    ["2024-02-28", 1, "2024-02-29"],
    ["2026-02-28", 1, "2026-03-01"],
    ["2026-03-01", -1, "2026-02-28"],
    ["2026-01-31", 30, "2026-03-02"],
    ["2026-12-18", 0, "2026-12-18"],
  ])("%s %+d jour(s) → %s", (iso, delta, expected) => {
    expect(addDays(iso, delta)).toBe(expected);
  });

  it("propriété : aller-retour et date toujours valide", () => {
    fc.assert(
      fc.property(isoDate, fc.integer({ min: -3650, max: 3650 }), (iso, delta) => {
        const moved = addDays(iso, delta);
        expect(isValidIsoDate(moved)).toBe(true);
        expect(addDays(moved, -delta)).toBe(iso);
      }),
    );
  });
});

describe("isValidIsoDate", () => {
  it.each(["2026-12-18", "2024-02-29", "2026-01-31", "2000-02-29"])("accepte %s", (iso) => {
    expect(isValidIsoDate(iso)).toBe(true);
  });
  it.each([
    "2026-02-29",
    "1900-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-10",
    "2026-1-01",
    "2026-12-1",
    "18/12/2026",
    "",
    "2026-12-18T00:00",
  ])("refuse « %s »", (iso) => {
    expect(isValidIsoDate(iso)).toBe(false);
  });
  it("propriété : toute date réelle est valide", () => {
    fc.assert(fc.property(isoDate, (iso) => isValidIsoDate(iso)));
  });
});

describe("formatage français", () => {
  it("formatDate", () => {
    expect(formatDate("2026-12-16")).toBe("16 décembre 2026");
    expect(formatDate("2026-12-01")).toBe("1er décembre 2026");
    expect(formatDate("2026-08-05")).toBe("5 août 2026");
  });

  it("formatDayHeader", () => {
    const today = "2026-12-18";
    expect(formatDayHeader("2026-12-18", today)).toBe("Aujourd'hui");
    expect(formatDayHeader("2026-12-17", today)).toBe("Hier");
    expect(formatDayHeader("2026-12-16", today)).toBe("Mercredi 16 décembre");
    expect(formatDayHeader("2026-12-01", today)).toBe("Mardi 1er décembre");
    expect(formatDayHeader("2025-12-31", today)).toBe("Mercredi 31 décembre 2025");
    // « Hier » à cheval sur deux années.
    expect(formatDayHeader("2026-12-31", "2027-01-01")).toBe("Hier");
  });

  it("formatShortDate", () => {
    const today = "2027-03-01";
    expect(formatShortDate("2027-03-01", today)).toBe("Aujourd'hui");
    expect(formatShortDate("2027-02-28", today)).toBe("Hier");
    expect(formatShortDate("2027-02-27", today)).toBe("27 février 2027");
  });

  it("formatMonth", () => {
    expect(formatMonth("2026-12")).toBe("décembre 2026");
    expect(formatMonth("2026-12", true)).toBe("Décembre 2026");
    expect(formatMonth("2027-02", true)).toBe("Février 2027");
  });
});
