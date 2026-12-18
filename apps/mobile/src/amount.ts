import { type Cents, MoneyParseError, parseMoney, toDecimalString } from "@krab/domain";

/**
 * Saisie d'un montant au pavé numérique, sous forme de texte français (« 12,50 »).
 * Aucun flottant : le texte est converti en centimes par parseMoney de @krab/domain.
 */
export type KeypadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "," | "⌫";

/** Au plus 9 chiffres avant la virgule (999 999 999,99 €). */
const MAX_UNITS = 9;

export function pressKey(current: string, key: KeypadKey): string {
  if (key === "⌫") return current.slice(0, -1);
  if (key === ",") {
    if (current.includes(",")) return current;
    return current === "" ? "0," : `${current},`;
  }
  const [units = "", decimals] = current.split(",");
  if (decimals !== undefined) {
    return decimals.length >= 2 ? current : `${current}${key}`;
  }
  if (units === "0") return key; // pas de zéro non significatif
  if (units.length >= MAX_UNITS) return current;
  return `${current}${key}`;
}

export type AmountCheck = { ok: true; cents: Cents } | { ok: false; message: string };

/**
 * Montant strictement positif exigé (une transaction n'est jamais nulle).
 * Accepte la virgule comme le point (clavier décimal du système), y compris en fin de saisie (« 12, »).
 */
export function checkAmount(text: string): AmountCheck {
  const cleaned = text.trim().replace(/[,.]$/, "").replace(".", ",");
  if (cleaned === "") return { ok: false, message: "Saisis un montant." };
  let cents: Cents;
  try {
    cents = parseMoney(cleaned);
  } catch (e) {
    if (e instanceof MoneyParseError)
      return { ok: false, message: "Montant invalide : 2 décimales au plus (ex. 12,50)." };
    throw e;
  }
  if (cents <= 0n) return { ok: false, message: "Le montant doit être supérieur à 0 €." };
  return { ok: true, cents };
}

/** Saisie en cours → centimes (0 si vide ou invalide), pour l'affichage. */
export function inputToCents(text: string): Cents {
  const checked = checkAmount(text);
  return checked.ok ? checked.cents : 0n;
}

/** Centimes → texte modifiable « 1234,50 » (sans séparateur de milliers). */
export function centsToInput(cents: Cents): string {
  return toDecimalString(cents < 0n ? -cents : cents).replace(".", ",");
}

/** Affichage de la saisie en cours : « 1 234,5 » avec espaces fines pour les milliers. */
export function displayAmountInput(text: string): string {
  if (text === "") return "0";
  const [units = "", decimals] = text.split(",");
  const grouped = units.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f");
  return decimals === undefined ? grouped : `${grouped},${decimals}`;
}
