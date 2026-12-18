import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  MoneyParseError,
  allocate,
  divideRoundHalfEven,
  MINUS_SIGN,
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
    expect(nbsp(formatMoney(-5n))).toBe("\u22120,05 €");
    expect(nbsp(formatMoney(-123456n))).toBe("−1 234,56 €");
    expect(formatMoney(0n)).toBe("0,00\u00a0€");
  });
  it("utilise le vrai signe moins U+2212, jamais le trait d'union", () => {
    expect(MINUS_SIGN).toBe("\u2212");
    const out = formatMoney(-310n);
    expect(out.startsWith("\u2212")).toBe(true);
    expect(out).not.toContain("-");
  });
  it("affiche le signe si demandé", () => {
    expect(nbsp(formatMoney(1250n, { signDisplay: "always" }))).toBe("+12,50 €");
    expect(nbsp(formatMoney(-1250n, { signDisplay: "always" }))).toBe("−12,50 €");
    expect(nbsp(formatMoney(0n, { signDisplay: "always" }))).toBe("+0,00 €");
    expect(nbsp(formatMoney(0n, { signDisplay: "exceptZero" }))).toBe("0,00 €");
    expect(nbsp(formatMoney(1n, { signDisplay: "exceptZero" }))).toBe("+0,01 €");
    expect(nbsp(formatMoney(-1n, { signDisplay: "exceptZero" }))).toBe("−0,01 €");
    expect(nbsp(formatMoney(-1250n, { signDisplay: "never" }))).toBe("12,50 €");
    expect(nbsp(formatMoney(1250n, { signDisplay: "never" }))).toBe("12,50 €");
  });
  it("produit le même résultat qu'Intl fr-FR, au signe moins près", () => {
    const intl = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
    for (const c of [0n, 5n, 123456n, -5n, -987654321n, 100000000n]) {
      const expected = intl
        .format(toDecimalString(c) as unknown as number)
        .replace(/^[-\u2212]/, MINUS_SIGN);
      expect(formatMoney(c)).toBe(expected);
    }
  });
  it("reste exact pour de très grands montants", () => {
    expect(nbsp(formatMoney(900719925474099199n))).toBe("9 007 199 254 740 991,99 €");
    expect(nbsp(formatMoney(-900719925474099199n))).toBe("−9 007 199 254 740 991,99 €");
  });
  it("propriété : signe et valeur absolue cohérents pour tout montant", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }), (cents) => {
        const out = formatMoney(cents);
        expect(out).not.toContain("-");
        expect(out.startsWith(MINUS_SIGN)).toBe(cents < 0n);
        // Le montant négatif = signe moins + affichage de la valeur absolue.
        if (cents < 0n) expect(out).toBe(MINUS_SIGN + formatMoney(-cents));
        // Retirer signe et séparateurs redonne la représentation décimale exacte.
        const digits = out
          .replace(MINUS_SIGN, "-")
          .replace(/[\u202f\u00a0€]/g, "")
          .replace(",", ".");
        expect(digits).toBe(toDecimalString(cents));
      }),
    );
  });
  it("propriété : signDisplay never/always/exceptZero", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -(10n ** 12n), max: 10n ** 12n }), (cents) => {
        const absolute = formatMoney(cents < 0n ? -cents : cents);
        expect(formatMoney(cents, { signDisplay: "never" })).toBe(absolute);
        expect(formatMoney(cents, { signDisplay: "always" })).toBe(
          (cents < 0n ? MINUS_SIGN : "+") + absolute,
        );
        expect(formatMoney(cents, { signDisplay: "exceptZero" })).toBe(
          (cents < 0n ? MINUS_SIGN : cents > 0n ? "+" : "") + absolute,
        );
      }),
    );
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
