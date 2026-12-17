import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MoneyParseError,
  allocate,
  divideRoundHalfEven,
  formatMoney,
  parseMoney,
  percentBasisPoints,
  toDecimalString,
} from "./money";

const nbsp = (s: string) => s.replace(/[\u00a0\u202f]/g, " ");

describe("parseMoney", () => {
  it.each([
    ["12", 1200n],
    ["12,5", 1250n],
    ["12.50", 1250n],
    ["0,01", 1n],
    ["1 234,56", 123456n],
    ["21,98 €", 2198n],
    ["-3,10", -310n],
  ])("« %s » → %s centimes", (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });

  it.each(["", "abc", "1,234", "12,", ",5", "1.2.3", "1e3", "1 2 3", "12 34,5"])(
    "refuse « %s »",
    (input) => {
      expect(() => parseMoney(input)).toThrow(MoneyParseError);
    },
  );

  it("aller-retour exact avec toDecimalString", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }), (cents) => {
        expect(parseMoney(toDecimalString(cents))).toBe(cents);
      }),
    );
  });
});

describe("formatMoney", () => {
  it("formate en fr-FR", () => {
    expect(nbsp(formatMoney(123456n))).toBe("1 234,56 €");
    expect(nbsp(formatMoney(-5n))).toBe("-0,05 €");
  });
  it("affiche le signe si demandé", () => {
    expect(nbsp(formatMoney(1250n, { signDisplay: "always" }))).toBe("+12,50 €");
    expect(nbsp(formatMoney(0n, { signDisplay: "exceptZero" }))).toBe("0,00 €");
  });
  it("produit le même résultat qu'Intl fr-FR", () => {
    const intl = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
    for (const c of [0n, 5n, 123456n, -987654321n, 100000000n]) {
      expect(formatMoney(c)).toBe(intl.format(toDecimalString(c) as unknown as number));
    }
  });
  it("reste exact pour de très grands montants", () => {
    expect(nbsp(formatMoney(900719925474099199n))).toBe("9 007 199 254 740 991,99 €");
  });
});

describe("le piège des flottants est évité", () => {
  it("0,10 + 0,20 = 0,30 exactement", () => {
    expect(parseMoney("0,10") + parseMoney("0,20")).toBe(parseMoney("0,30"));
  });
});

describe("divideRoundHalfEven", () => {
  it.each([
    [5n, 2n, 2n],
    [7n, 2n, 4n],
    [-5n, 2n, -2n],
    [10n, 3n, 3n],
    [11n, 3n, 4n],
  ])("%s / %s → %s", (n, d, q) => expect(divideRoundHalfEven(n, d)).toBe(q));
});

describe("allocate", () => {
  it("répartit 10,00 € en 3 sans perdre de centime", () => {
    expect(allocate(1000n, [1, 1, 1])).toEqual([334n, 333n, 333n]);
  });
  it("gère les montants négatifs", () => {
    expect(allocate(-1000n, [1, 1, 1])).toEqual([-334n, -333n, -333n]);
  });
  it("propriété : la somme est toujours conservée", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 9n), max: 10n ** 9n }),
        fc
          .array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 12 })
          .filter((w) => w.some((x) => x > 0)),
        (total, weights) => {
          const parts = allocate(total, weights);
          expect(parts.reduce((a, b) => a + b, 0n)).toBe(total);
          expect(parts).toHaveLength(weights.length);
        },
      ),
    );
  });
});

describe("percentBasisPoints", () => {
  it("calcule le % consommé", () => {
    expect(percentBasisPoints(125n, 250n)).toBe(5000n);
    expect(percentBasisPoints(1n, 3n)).toBe(3333n);
    expect(percentBasisPoints(0n, 0n)).toBe(0n);
  });
});
