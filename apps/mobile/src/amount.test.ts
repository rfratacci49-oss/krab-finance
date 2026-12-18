import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type KeypadKey,
  centsToInput,
  checkAmount,
  displayAmountInput,
  inputToCents,
  pressKey,
} from "./amount";

/** Plus grand montant saisissable au pavé : 999 999 999,99 €. */
const MAX_CENTS = 99_999_999_999n;

const type = (keys: string, start = "") =>
  [...keys].reduce((text, key) => pressKey(text, key as KeypadKey), start);

const KEYS: KeypadKey[] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ",", "⌫"];

describe("pressKey", () => {
  it("compose un montant chiffre par chiffre", () => {
    expect(type("1250")).toBe("1250");
    expect(type("12,5")).toBe("12,5");
    expect(type("12,50")).toBe("12,50");
  });

  it("supprime le zéro non significatif", () => {
    expect(type("0")).toBe("0");
    expect(type("00")).toBe("0");
    expect(type("05")).toBe("5");
    expect(type("007")).toBe("7");
  });

  it("virgule : « 0, » sur saisie vide, une seule virgule", () => {
    expect(pressKey("", ",")).toBe("0,");
    expect(pressKey("12", ",")).toBe("12,");
    expect(pressKey("12,", ",")).toBe("12,");
    expect(pressKey("12,5", ",")).toBe("12,5");
    expect(type(",05")).toBe("0,05");
  });

  it("au plus 2 décimales", () => {
    expect(pressKey("12,50", "1")).toBe("12,50");
    expect(type("0,999")).toBe("0,99");
  });

  it("au plus 9 chiffres avant la virgule", () => {
    expect(type("1234567890")).toBe("123456789");
    expect(type("999999999,99")).toBe("999999999,99");
    expect(pressKey("999999999", "9")).toBe("999999999");
    expect(pressKey("999999999", ",")).toBe("999999999,");
  });

  it("⌫ efface le dernier caractère, sans erreur sur une saisie vide", () => {
    expect(pressKey("12,5", "⌫")).toBe("12,");
    expect(pressKey("12,", "⌫")).toBe("12");
    expect(pressKey("1", "⌫")).toBe("");
    expect(pressKey("", "⌫")).toBe("");
  });

  it("propriété : toute suite de touches donne une saisie bien formée et dans les limites", () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...KEYS), { maxLength: 40 }), (keys) => {
        const text = keys.reduce(pressKey, "");
        expect(text).toMatch(/^(?:(?:0|[1-9]\d{0,8})(?:,\d{0,2})?)?$/);
        const cents = inputToCents(text);
        expect(cents >= 0n && cents <= MAX_CENTS).toBe(true);
      }),
    );
  });
});

describe("checkAmount", () => {
  it.each([
    ["12", 1200n],
    ["12,5", 1250n],
    ["12,50", 1250n],
    ["12.5", 1250n],
    ["12.50", 1250n],
    ["12,", 1200n],
    ["12.", 1200n],
    ["0,01", 1n],
    ["0.01", 1n],
    [" 7,00 ", 700n],
    ["1 234,56", 123456n],
    ["999999999,99", MAX_CENTS],
  ])("accepte « %s » → %s centimes", (text, cents) => {
    expect(checkAmount(text)).toEqual({ ok: true, cents });
  });

  it.each(["", "   ", ",", "."])("demande un montant pour « %s »", (text) => {
    expect(checkAmount(text)).toEqual({ ok: false, message: "Saisis un montant." });
  });

  it.each(["0", "0,", "0,0", "0,00", "0.00", "-5", "-0,01", "-12,50", "-0"])(
    "refuse le montant nul ou négatif « %s »",
    (text) => {
      expect(checkAmount(text)).toEqual({
        ok: false,
        message: "Le montant doit être supérieur à 0 €.",
      });
    },
  );

  it.each(["12,345", "0,001", "abc", "1,2,3", "1.234,56", "12.,", "\u221212", "1e3"])(
    "refuse la saisie invalide « %s »",
    (text) => {
      expect(checkAmount(text)).toEqual({
        ok: false,
        message: "Montant invalide : 2 décimales au plus (ex. 12,50).",
      });
    },
  );
});

describe("inputToCents", () => {
  it("vaut 0 pour une saisie vide, nulle ou invalide", () => {
    for (const text of ["", "0", "0,", "-5", "abc", "12,345"]) expect(inputToCents(text)).toBe(0n);
  });
  it("convertit une saisie valide", () => {
    expect(inputToCents("12,5")).toBe(1250n);
    expect(inputToCents("0,")).toBe(0n);
  });
});

describe("centsToInput", () => {
  it.each([
    [0n, "0,00"],
    [1n, "0,01"],
    [1250n, "12,50"],
    [123456n, "1234,56"],
    [MAX_CENTS, "999999999,99"],
    [-1250n, "12,50"],
  ])("%s centimes → « %s »", (cents, text) => {
    expect(centsToInput(cents)).toBe(text);
  });
});

describe("aller-retour centimes → saisie → centimes", () => {
  const positive = fc.bigInt({ min: 1n, max: MAX_CENTS });

  it("avec la virgule", () => {
    fc.assert(
      fc.property(positive, (cents) => {
        expect(inputToCents(centsToInput(cents))).toBe(cents);
      }),
    );
  });

  it("avec le point (clavier décimal du système)", () => {
    fc.assert(
      fc.property(positive, (cents) => {
        expect(inputToCents(centsToInput(cents).replace(",", "."))).toBe(cents);
      }),
    );
  });

  it("un montant négatif est ressaisi en valeur absolue", () => {
    fc.assert(
      fc.property(positive, (cents) => {
        expect(inputToCents(centsToInput(-cents))).toBe(cents);
      }),
    );
  });

  it("0 centime reste 0 mais n'est pas un montant valide", () => {
    expect(inputToCents(centsToInput(0n))).toBe(0n);
    expect(checkAmount(centsToInput(0n)).ok).toBe(false);
  });

  it("taper la saisie au pavé redonne le même texte (limites incluses)", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: 0n, max: MAX_CENTS }), (cents) => {
        const text = centsToInput(cents);
        expect(type(text)).toBe(text);
      }),
      { examples: [[0n], [1n], [MAX_CENTS]] },
    );
  });
});

describe("displayAmountInput", () => {
  it.each([
    ["", "0"],
    ["0", "0"],
    ["0,", "0,"],
    ["123", "123"],
    ["1234", "1\u202f234"],
    ["1234,5", "1\u202f234,5"],
    ["999999999,99", "999\u202f999\u202f999,99"],
  ])("« %s » → « %s »", (text, shown) => {
    expect(displayAmountInput(text)).toBe(shown);
  });
});
