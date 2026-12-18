import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  RECURRENCE_WEEKDAYS,
  type RecurrenceRule,
  addDays,
  describeRule,
  endOfMonth,
  formatRule,
  nextOccurrence,
  occurrencesBetween,
  parseRule,
} from "./recurrence";

describe("analyse et sérialisation", () => {
  it("lit les règles prises en charge", () => {
    expect(parseRule("FREQ=MONTHLY;BYMONTHDAY=5")).toEqual({
      freq: "MONTHLY",
      interval: 1,
      byMonthDay: 5,
    });
    expect(parseRule("RRULE:freq=weekly;interval=2;byday=TH,MO,MO")).toEqual({
      freq: "WEEKLY",
      interval: 2,
      byDay: ["MO", "TH"],
    });
    expect(parseRule("FREQ=MONTHLY;BYMONTHDAY=-1").byMonthDay).toBe(-1);
    expect(parseRule("FREQ=YEARLY")).toEqual({ freq: "YEARLY", interval: 1 });
  });
  it("sérialise sous forme canonique", () => {
    expect(formatRule({ freq: "MONTHLY", interval: 1, byMonthDay: 5 })).toBe(
      "FREQ=MONTHLY;BYMONTHDAY=5",
    );
    expect(formatRule({ freq: "WEEKLY", interval: 2, byDay: ["FR", "MO"] })).toBe(
      "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR",
    );
  });
  it.each([
    "",
    "FREQ=DAILY",
    "FREQ=MONTHLY;BYMONTHDAY=0",
    "FREQ=MONTHLY;BYMONTHDAY=32",
    "FREQ=MONTHLY;BYMONTHDAY=-2",
    "FREQ=WEEKLY;BYMONTHDAY=5",
    "FREQ=MONTHLY;BYDAY=MO",
    "FREQ=WEEKLY;BYDAY=XX",
    "FREQ=WEEKLY;BYDAY=1MO",
    "FREQ=MONTHLY;INTERVAL=0",
    "FREQ=MONTHLY;INTERVAL=100",
    "FREQ=MONTHLY;COUNT=3",
    "FREQ=MONTHLY;FREQ=WEEKLY",
    "INTERVAL=2",
  ])("refuse « %s »", (text) => {
    expect(() => parseRule(text)).toThrow();
  });
});

describe("occurrences", () => {
  const monthly5 = parseRule("FREQ=MONTHLY;BYMONTHDAY=5");
  it("loyer le 5 du mois", () => {
    expect(occurrencesBetween(monthly5, "2026-01-01", "2026-01-01", "2026-03-31")).toEqual([
      "2026-01-05",
      "2026-02-05",
      "2026-03-05",
    ]);
  });
  it("dtstart n'est une occurrence que s'il respecte la règle", () => {
    expect(occurrencesBetween(monthly5, "2026-01-10", "2026-01-01", "2026-02-28")).toEqual([
      "2026-02-05",
    ]);
  });
  it("un 31 tombe le dernier jour des mois plus courts, années bissextiles comprises", () => {
    const r = parseRule("FREQ=MONTHLY;BYMONTHDAY=31");
    expect(occurrencesBetween(r, "2027-01-01", "2027-01-01", "2027-04-30")).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
    ]);
    expect(occurrencesBetween(r, "2028-01-01", "2028-02-01", "2028-02-29")).toEqual(["2028-02-29"]);
  });
  it("dernier jour du mois (-1)", () => {
    const r = parseRule("FREQ=MONTHLY;BYMONTHDAY=-1");
    expect(occurrencesBetween(r, "2100-01-01", "2100-01-01", "2100-03-31")).toEqual([
      "2100-01-31",
      "2100-02-28", // 2100 n'est pas bissextile
      "2100-03-31",
    ]);
  });
  it("toutes les 2 semaines le lundi, à partir de la semaine de dtstart", () => {
    const r = parseRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO");
    // 2026-01-07 est un mercredi : la semaine de départ commence le lundi 5 (déjà passé).
    expect(occurrencesBetween(r, "2026-01-07", "2026-01-01", "2026-02-28")).toEqual([
      "2026-01-19",
      "2026-02-02",
      "2026-02-16",
    ]);
  });
  it("hebdomadaire sans BYDAY : jour de dtstart", () => {
    const r = parseRule("FREQ=WEEKLY");
    expect(occurrencesBetween(r, "2026-01-07", "2026-01-01", "2026-01-31")).toEqual([
      "2026-01-07",
      "2026-01-14",
      "2026-01-21",
      "2026-01-28",
    ]);
  });
  it("annuel : 29 février → 28 février les années non bissextiles", () => {
    const r = parseRule("FREQ=YEARLY");
    expect(occurrencesBetween(r, "2028-02-29", "2028-01-01", "2032-12-31")).toEqual([
      "2028-02-29",
      "2029-02-28",
      "2030-02-28",
      "2031-02-28",
      "2032-02-29",
    ]);
  });
  it("tous les 3 mois, compté depuis le mois de dtstart", () => {
    const r = parseRule("FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=1");
    expect(occurrencesBetween(r, "2026-02-01", "2026-05-15", "2027-01-31")).toEqual([
      "2026-08-01",
      "2026-11-01",
    ]);
  });
  it("fenêtre vide ou inversée", () => {
    expect(occurrencesBetween(monthly5, "2026-01-01", "2026-01-06", "2026-02-04")).toEqual([]);
    expect(occurrencesBetween(monthly5, "2026-01-01", "2026-03-01", "2026-01-01")).toEqual([]);
  });
  it("prochaine occurrence", () => {
    expect(nextOccurrence(monthly5, "2026-01-01", "2026-01-05")).toBe("2026-01-05");
    expect(nextOccurrence(monthly5, "2026-01-01", "2026-01-06")).toBe("2026-02-05");
    expect(nextOccurrence(monthly5, "2026-06-01", "2026-01-01")).toBe("2026-06-05");
    expect(nextOccurrence(monthly5, "2026-12-06", "2026-12-06")).toBe("2027-01-05");
  });
});

describe("dates", () => {
  it("addDays et endOfMonth", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(endOfMonth("2028-02-10")).toBe("2028-02-29");
    expect(endOfMonth("2026-12-10")).toBe("2026-12-31");
  });
});

describe("libellés", () => {
  it.each([
    ["FREQ=MONTHLY;BYMONTHDAY=5", "2026-01-01", "Tous les mois le 5"],
    ["FREQ=MONTHLY;BYMONTHDAY=1", "2026-01-01", "Tous les mois le 1er"],
    ["FREQ=MONTHLY;BYMONTHDAY=-1", "2026-01-01", "Tous les mois le dernier jour"],
    ["FREQ=MONTHLY;INTERVAL=3", "2026-01-15", "Tous les 3 mois le 15"],
    ["FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", "2026-01-01", "Toutes les 2 semaines le lundi"],
    ["FREQ=WEEKLY", "2026-01-07", "Toutes les semaines le mercredi"],
    [
      "FREQ=WEEKLY;BYDAY=MO,WE,FR",
      "2026-01-01",
      "Toutes les semaines le lundi, le mercredi et le vendredi",
    ],
    ["FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR,SA,SU", "2026-01-01", "Tous les jours"],
    ["FREQ=YEARLY", "2026-07-14", "Tous les ans le 14 juillet"],
    ["FREQ=YEARLY;INTERVAL=2", "2026-01-01", "Tous les 2 ans le 1er janvier"],
  ])("%s depuis %s → « %s »", (rule, start, label) => {
    expect(describeRule(parseRule(rule), start)).toBe(label);
  });
});

// ── Propriétés ──────────────────────────────────────────────────────────────
const isoDateArb = fc.integer({ min: 0, max: 365 * 60 }).map((n) => addDays("1990-01-01", n));
const ruleArb: fc.Arbitrary<RecurrenceRule> = fc.oneof(
  fc.record({
    freq: fc.constant("MONTHLY" as const),
    interval: fc.integer({ min: 1, max: 12 }),
    byMonthDay: fc.oneof(fc.constant(-1), fc.integer({ min: 1, max: 31 })),
  }),
  fc.record({
    freq: fc.constant("MONTHLY" as const),
    interval: fc.integer({ min: 1, max: 12 }),
  }),
  fc.record({
    freq: fc.constant("WEEKLY" as const),
    interval: fc.integer({ min: 1, max: 8 }),
    byDay: fc.subarray([...RECURRENCE_WEEKDAYS], { minLength: 1 }),
  }),
  fc.record({ freq: fc.constant("YEARLY" as const), interval: fc.integer({ min: 1, max: 4 }) }),
);
const caseArb = fc.record({
  rule: ruleArb,
  dtstart: isoDateArb,
  from: isoDateArb,
  span: fc.integer({ min: 0, max: 800 }),
});

describe("propriétés", () => {
  it("occurrences strictement croissantes, dans la fenêtre, ≥ dtstart", () => {
    fc.assert(
      fc.property(caseArb, ({ rule, dtstart, from, span }) => {
        const to = addDays(from, span);
        const occ = occurrencesBetween(rule, dtstart, from, to);
        occ.forEach((d, i) => {
          expect(d >= from && d <= to && d >= dtstart).toBe(true);
          if (i > 0) expect(d > occ[i - 1]!).toBe(true);
        });
      }),
    );
  });

  it("cohérence avec nextOccurrence : chaque occurrence suit la précédente sans trou", () => {
    fc.assert(
      fc.property(caseArb, ({ rule, dtstart, from, span }) => {
        const to = addDays(from, span);
        const occ = occurrencesBetween(rule, dtstart, from, to);
        const first = nextOccurrence(rule, dtstart, from);
        if (occ.length === 0) expect(first > to).toBe(true);
        else expect(occ[0]).toBe(first);
        for (let i = 1; i < occ.length; i++)
          expect(nextOccurrence(rule, dtstart, addDays(occ[i - 1]!, 1))).toBe(occ[i]);
        if (occ.length)
          expect(nextOccurrence(rule, dtstart, addDays(occ.at(-1)!, 1)) > to).toBe(true);
      }),
    );
  });

  it("une fenêtre découpée en deux donne les mêmes occurrences", () => {
    fc.assert(
      fc.property(caseArb, fc.nat(), ({ rule, dtstart, from, span }, cut) => {
        const to = addDays(from, span);
        const mid = addDays(from, span === 0 ? 0 : cut % span);
        const whole = occurrencesBetween(rule, dtstart, from, to);
        const split = [
          ...occurrencesBetween(rule, dtstart, from, mid),
          ...occurrencesBetween(rule, dtstart, addDays(mid, 1), to),
        ];
        expect(split).toEqual(whole);
      }),
    );
  });

  it("mensuel : une occurrence par période, jamais au-delà de la fin du mois", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 31 }),
        isoDateArb,
        fc.integer({ min: 1, max: 48 }),
        (day, dtstart, months) => {
          const rule: RecurrenceRule = { freq: "MONTHLY", interval: 1, byMonthDay: day };
          const from = `${dtstart.slice(0, 7)}-01`;
          const to = endOfMonth(addDays(from, months * 31 - 1));
          const occ = occurrencesBetween(rule, from, from, to);
          const months_ = new Set(occ.map((d) => d.slice(0, 7)));
          expect(months_.size).toBe(occ.length);
          for (const d of occ) {
            const expected = Math.min(day, Number(endOfMonth(d).slice(8)));
            expect(Number(d.slice(8))).toBe(expected);
          }
        },
      ),
    );
  });

  it("formatRule ∘ parseRule est stable", () => {
    fc.assert(
      fc.property(ruleArb, (rule) => {
        const text = formatRule(rule);
        expect(formatRule(parseRule(text))).toBe(text);
      }),
    );
  });
});
