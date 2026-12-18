/**
 * CSV « à la française », ouvert tel quel par Excel FR, LibreOffice et Numbers :
 * séparateur `;`, virgule décimale, dates JJ/MM/AAAA, UTF-8 avec BOM, fins de ligne CRLF (RFC 4180).
 */
import { toDecimalString } from "@krab/domain";
import type { XlsxCell, XlsxColumn } from "./xlsx";

const BOM = "\uFEFF";

/**
 * Injection de formules (CSV injection, OWASP) : un texte commençant par = + - @ (y compris en
 * pleine chasse, ou après des espaces ou guillemets) ou par une tabulation / un saut de ligne serait
 * exécuté comme formule par un tableur. On le préfixe d'une apostrophe.
 */
const FORMULA_START = /^[\s\u00A0\u3000"']*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|^[\t\r\n]/;

export function neutralizeFormula(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/**
 * Entre guillemets dès qu'un séparateur possible apparaît (; , tabulation) : un tableur réglé sur
 * un autre séparateur ne découpe pas le champ en cellules non neutralisées.
 */
export function csvField(value: string): string {
  return /[",;\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

function cellText(cell: XlsxCell): string {
  switch (cell.kind) {
    case "empty":
      return "";
    case "text":
      return csvField(neutralizeFormula(cell.value));
    case "money":
      // Nombre (jamais du texte) : pas de préfixe, le signe moins est voulu.
      return toDecimalString(cell.cents).replace(".", ",");
    case "date": {
      const [y, m, d] = cell.iso.split("-");
      return `${d}/${m}/${y}`;
    }
    case "month": {
      const [y, m] = cell.key.split("-");
      return `${m}/${y}`;
    }
  }
}

export function buildCsv(columns: readonly XlsxColumn[], rows: readonly (readonly XlsxCell[])[]) {
  const lines = [
    columns.map((c) => csvField(c.header)).join(";"),
    ...rows.map((r) => r.map(cellText).join(";")),
  ];
  return BOM + lines.join("\r\n") + "\r\n";
}
