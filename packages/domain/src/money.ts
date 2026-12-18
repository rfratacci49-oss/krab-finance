/**
 * Montants financiers — règle d'or (ADR 0004) :
 * tous les montants sont des entiers en centimes (`bigint`). Aucun flottant.
 */

export type Cents = bigint;
export type Currency = "EUR";

export const ZERO: Cents = 0n;

export class MoneyParseError extends Error {
  constructor(input: string) {
    super(`Montant invalide : « ${input} »`);
    this.name = "MoneyParseError";
  }
}

/**
 * Convertit une saisie utilisateur en centimes.
 * Accepte « 12 », « 12,5 », « 12.50 », « 1 234,56 », « -3,10 ». Refuse plus de 2 décimales.
 */
export function parseMoney(input: string): Cents {
  const trimmed = input.trim().replace(/\s*€$/, "");
  // Séparateurs de milliers autorisés uniquement par groupes de 3 chiffres (« 1 234 567,89 »).
  if (
    /[\s\u00a0\u202f]/.test(trimmed) &&
    !/^[+-]?\d{1,3}([\s\u00a0\u202f]\d{3})+([.,]\d{1,2})?$/.test(trimmed)
  ) {
    throw new MoneyParseError(input);
  }
  const cleaned = trimmed.replace(/[\s\u00a0\u202f]/g, "");
  const match = /^([+-]?)(\d+)(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!match) throw new MoneyParseError(input);
  const [, sign, units, decimals = ""] = match;
  const cents = BigInt(units!) * 100n + BigInt(decimals.padEnd(2, "0") || "0");
  return sign === "-" ? -cents : cents;
}

/** Représentation décimale exacte (« -1234.50 ») sans passer par un flottant. */
export function toDecimalString(cents: Cents): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const units = abs / 100n;
  const rest = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${units}.${rest}`;
}

/** Signe moins typographique (U+2212), utilisé par `formatMoney`. */
export const MINUS_SIGN = "\u2212";

export interface FormatOptions {
  currency?: Currency;
  signDisplay?: "auto" | "always" | "exceptZero" | "never";
}

/**
 * Formate pour l'affichage (fr-FR : « 1 234,50 € »).
 * Implémentation sans Intl ni flottant : résultat identique sur Node, navigateurs et Hermes (mobile).
 * Espaces : U+202F (milliers) et U+00A0 (avant le symbole), comme Intl en fr-FR.
 * Signe : vrai signe moins typographique U+2212 « − » pour les montants négatifs
 * (Intl fr-FR produit un trait d'union « - ») ; « + » pour les positifs avec `always`/`exceptZero`.
 * Ce texte est destiné à l'affichage uniquement : ne pas le re-parser (utiliser `toDecimalString`).
 */
export function formatMoney(cents: Cents, options: FormatOptions = {}): string {
  const { currency = "EUR", signDisplay = "auto" } = options;
  const negative = cents < 0n;
  const [units, decimals] = toDecimalString(negative ? -cents : cents).split(".") as [
    string,
    string,
  ];
  const grouped = units.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  const symbol = currency === "EUR" ? "€" : currency;
  const sign =
    signDisplay === "never"
      ? ""
      : negative
        ? MINUS_SIGN
        : signDisplay === "always" || (signDisplay === "exceptZero" && cents !== 0n)
          ? "+"
          : "";
  return `${sign}${grouped},${decimals}\u00a0${symbol}`;
}

export function sum(values: readonly Cents[]): Cents {
  return values.reduce((acc, v) => acc + v, ZERO);
}

export function abs(value: Cents): Cents {
  return value < 0n ? -value : value;
}

/**
 * Division entière arrondie « au demi pair » (arrondi bancaire).
 * divideRoundHalfEven(5n, 2n) === 2n ; divideRoundHalfEven(7n, 2n) === 4n.
 */
export function divideRoundHalfEven(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new RangeError("Division par zéro");
  if (denominator < 0n) return divideRoundHalfEven(-numerator, -denominator);
  const negative = numerator < 0n;
  const n = negative ? -numerator : numerator;
  let q = n / denominator;
  const r = n % denominator;
  const twice = r * 2n;
  if (twice > denominator || (twice === denominator && q % 2n === 1n)) q += 1n;
  return negative ? -q : q;
}

/**
 * Répartit un montant selon des poids entiers sans perdre de centime
 * (méthode du plus fort reste). La somme du résultat vaut toujours `total`.
 * allocate(1000n, [1, 1, 1]) → [334n, 333n, 333n]
 */
export function allocate(total: Cents, weights: readonly (bigint | number)[]): Cents[] {
  if (weights.length === 0) throw new RangeError("Au moins un poids est requis");
  const w = weights.map((x) => BigInt(x));
  if (w.some((x) => x < 0n)) throw new RangeError("Les poids doivent être positifs");
  const totalWeight = w.reduce((a, b) => a + b, 0n);
  if (totalWeight === 0n) throw new RangeError("La somme des poids doit être positive");

  const negative = total < 0n;
  const t = negative ? -total : total;
  const shares = w.map((x) => (t * x) / totalWeight);
  const remainders = w.map((x, i) => ({ i, r: (t * x) % totalWeight }));
  let leftover = t - shares.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (leftover === 0n) break;
    shares[i] = shares[i]! + 1n;
    leftover -= 1n;
  }
  return negative ? shares.map((s) => -s) : shares;
}

/** Pourcentage en points de base (1 % = 100 bp), arrondi bancaire. */
export function percentBasisPoints(part: Cents, whole: Cents): bigint {
  if (whole === 0n) return part === 0n ? 0n : 10_000n;
  return divideRoundHalfEven(part * 10_000n, whole);
}
