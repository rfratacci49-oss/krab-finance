import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  detectDateFormat,
  detectDelimiter,
  extractRows,
  guessMapping,
  importKeys,
  labelSignature,
  parseBankAmount,
  parseBankDate,
  parseCsv,
  redactBankLabel,
} from "./bank-import";
import { toDecimalString } from "./money";

describe("parseCsv / detectDelimiter", () => {
  it("guillemets, guillemets doublés, séparateur et saut de ligne dans un champ", () => {
    expect(parseCsv('a;"b;c";"dit ""oui"""\r\n"l1\nl2";x;y\n', ";")).toEqual([
      ["a", "b;c", 'dit "oui"'],
      ["l1\nl2", "x", "y"],
    ]);
  });
  it("devine le séparateur", () => {
    expect(detectDelimiter("Date;Libellé;Montant\n01/01/2026;Café;-2,50\n")).toBe(";");
    expect(detectDelimiter('Date,Description,Amount\n2026-01-01,"Café, croissant",-2.50\n')).toBe(
      ",",
    );
    expect(detectDelimiter("Date\tLibellé\tMontant\n01/01/2026\tCafé\t-2,50\n")).toBe("\t");
  });
});

describe("parseBankDate / detectDateFormat", () => {
  it("formats usuels", () => {
    expect(parseBankDate("05/01/2026", "DD/MM/YYYY")).toBe("2026-01-05");
    expect(parseBankDate("5-1-2026", "DD/MM/YYYY")).toBe("2026-01-05");
    expect(parseBankDate("05.01.26", "DD/MM/YY")).toBe("2026-01-05");
    expect(parseBankDate("2026-01-05", "YYYY-MM-DD")).toBe("2026-01-05");
    expect(parseBankDate("2026-01-05T00:00:00", "YYYY-MM-DD")).toBe("2026-01-05");
    expect(parseBankDate("01/05/2026", "MM/DD/YYYY")).toBe("2026-01-05");
  });
  it("refuse les dates impossibles", () => {
    expect(parseBankDate("31/02/2026", "DD/MM/YYYY")).toBeNull();
    expect(parseBankDate("29/02/2025", "DD/MM/YYYY")).toBeNull();
    expect(parseBankDate("29/02/2024", "DD/MM/YYYY")).toBe("2024-02-29");
    expect(parseBankDate("05/01/26", "DD/MM/YYYY")).toBeNull();
    expect(parseBankDate("hier", "DD/MM/YYYY")).toBeNull();
  });
  it("JJ/MM d'abord ; MM/JJ seulement si JJ/MM est impossible", () => {
    expect(detectDateFormat(["05/01/2026", "12/01/2026"])).toBe("DD/MM/YYYY");
    expect(detectDateFormat(["01/13/2026", "01/05/2026"])).toBe("MM/DD/YYYY");
    expect(detectDateFormat(["05/01/26"])).toBe("DD/MM/YY");
    expect(detectDateFormat(["n/a"])).toBeNull();
  });
});

describe("parseBankAmount", () => {
  it.each([
    ["-12,50", -1250n],
    ["12,5", 1250n],
    ["+12,50 €", 1250n],
    ["1 234,56", 123456n],
    ["1\u00a0234,56", 123456n],
    ["-1.234,56", -123456n],
    ["1,234.56", 123456n],
    ["1234.56", 123456n],
    ["12", 1200n],
    ["1.234", 123400n],
    ["12,50-", -1250n],
    ["(12,50)", -1250n],
    ["\u221212,50", -1250n],
    ["EUR 3,00", 300n],
  ])("« %s » → %s", (input, cents) => {
    expect(parseBankAmount(input)).toBe(cents);
  });
  it.each([
    "",
    "abc",
    "12,",
    "1,23,45",
    "12.50.3",
    "1e3",
    "999999999999,00",
    "(-12,50)",
    "0,123",
    "12,50 CR",
    "1".repeat(30),
  ])("illisible : « %s »", (input) => {
    expect(parseBankAmount(input)).toBeNull();
  });
  it("relit exactement tout montant écrit à la française (propriété)", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -99_999_999_999n, max: 99_999_999_999n }), (c) => {
        const fr = toDecimalString(c).replace(".", ",");
        expect(parseBankAmount(fr)).toBe(c);
        expect(parseBankAmount(toDecimalString(c))).toBe(c);
      }),
    );
  });
});

const parse = (text: string) => parseCsv(text, detectDelimiter(text));

describe("guessMapping / extractRows", () => {
  it("montant signé, lignes d'introduction avant le tableau, ligne de solde ignorée", () => {
    const rows = parse(
      [
        "Compte courant n° 0123456789;;",
        "Solde au 31/01/2026;;1 234,56",
        "",
        "Date opération;Libellé;Montant",
        "05/01/2026;CB CARREFOUR 04/01;-45,20",
        "06/01/2026;VIR SALAIRE ACME;2 100,00",
        ";Solde final;1 234,56",
      ].join("\r\n"),
    );
    const m = guessMapping(rows)!;
    expect(m).toMatchObject({
      headerRow: 3,
      date: 0,
      label: 1,
      amount: 2,
      dateFormat: "DD/MM/YYYY",
    });
    expect(extractRows(rows, m)).toEqual({
      rows: [
        { line: 5, date: "2026-01-05", label: "CB CARREFOUR 04/01", amount: -4520n },
        { line: 6, date: "2026-01-06", label: "VIR SALAIRE ACME", amount: 210000n },
      ],
      errors: [],
    });
  });
  it("colonnes Débit / Crédit, date de valeur ignorée, libellé complémentaire", () => {
    const rows = parse(
      [
        "Date;Date de valeur;Libellé;Informations complémentaires;Débit;Crédit",
        "05/01/2026;06/01/2026;PRLV SEPA EDF;Facture janvier;-89,90;",
        "07/01/2026;07/01/2026;REMBOURSEMENT;;;15,00",
        "08/01/2026;08/01/2026;FRAIS;;2,00;",
      ].join("\n"),
    );
    const guessed = guessMapping(rows)!;
    // Le libellé complémentaire n'est jamais choisi d'office (IBAN, références…).
    expect(guessed).toMatchObject({
      date: 0,
      label: 2,
      label2: -1,
      amount: -1,
      debit: 4,
      credit: 5,
    });
    const m = { ...guessed, label2: 3 };
    expect(extractRows(rows, m).rows.map((r) => [r.label, r.amount])).toEqual([
      ["PRLV SEPA EDF Facture janvier", -8990n],
      ["REMBOURSEMENT", 1500n],
      ["FRAIS", -200n],
    ]);
  });
  it("signale les lignes illisibles sans bloquer les autres", () => {
    const rows = parse(
      "Date;Libellé;Montant\n05/01/2026;A;-1,00\n06/01/2026;B;abc\n07/01/2026;C;0,00\n",
    );
    const m = guessMapping(rows)!;
    const out = extractRows(rows, m);
    expect(out.rows).toHaveLength(1);
    expect(out.errors).toEqual([
      { line: 3, reason: "Montant illisible" },
      { line: 4, reason: "Montant nul" },
    ]);
  });
  it("format anglais (Revolut, N26…)", () => {
    const rows = parse(
      'Type,Started Date,Completed Date,Description,Amount,Currency\nCARD_PAYMENT,2026-01-05 10:12:00,2026-01-06 08:00:00,"Café, Paris",-3.20,EUR\n',
    );
    expect(guessMapping(rows)).toBeNull(); // pas de colonne « Date » reconnue : choix manuel
  });
  it("null si ce n'est pas un relevé", () => {
    expect(guessMapping(parse("a;b;c\n1;2;3\n"))).toBeNull();
  });
});

describe("robustesse et minimisation", () => {
  it("parseCsv reste linéaire sur un fichier hostile (1 Mo de guillemets)", () => {
    const hostile = 'a"'.repeat(500_000);
    const start = Date.now();
    parseCsv(hostile, ";");
    expect(Date.now() - start).toBeLessThan(1000);
  });
  it("années à 2 chiffres : pivot 70", () => {
    expect(parseBankDate("31/12/99", "DD/MM/YY")).toBe("1999-12-31");
    expect(parseBankDate("05/01/26", "DD/MM/YY")).toBe("2026-01-05");
  });
  it("masque IBAN, numéros de carte et références de mandat", () => {
    expect(redactBankLabel("VIR SEPA DE M DUPONT FR76 3000 6000 0112 3456 7890 189")).toBe(
      "VIR SEPA DE M DUPONT IBAN ****0189",
    );
    expect(redactBankLabel("CB 4970 1234 5678 9012 CARREFOUR")).toBe("CB ****9012 CARREFOUR");
    expect(redactBankLabel("PRLV EDF RUM: ABC123456789 ICS FR12ZZZ123456")).toBe(
      "PRLV EDF RUM: *** ICS ***",
    );
    expect(redactBankLabel("CB CARREFOUR 12/01")).toBe("CB CARREFOUR 12/01");
  });
  it("lignes de solde ignorées, caractères de contrôle retirés, libellé masqué avant la clé", () => {
    const rows = parse(
      [
        "Date;Libellé;Montant",
        "31/10/2026;SOLDE PRECEDENT;1 234,56",
        "05/11/2026;VIR\u202e DE FR7630006000011234567890189;100,00",
        "30/11/2026;Total des opérations;100,00",
      ].join("\n"),
    );
    const out = extractRows(rows, guessMapping(rows)!);
    expect(out.rows).toEqual([
      { line: 3, date: "2026-11-05", label: "VIR DE IBAN ****0189", amount: 10000n },
    ]);
    expect(out.errors.map((e) => e.reason)).toEqual([
      "Ligne de solde ignorée",
      "Ligne de solde ignorée",
    ]);
  });
});

describe("importKeys / labelSignature", () => {
  it("deux opérations identiques du même fichier gardent des clés distinctes et stables", () => {
    const cafe = { date: "2026-01-05", amount: -250n, label: "CB  Café du coin" };
    const keys = importKeys([cafe, cafe, { ...cafe, amount: -300n }]);
    expect(keys).toEqual([
      "2026-01-05|-250|CB CAFÉ DU COIN|1",
      "2026-01-05|-250|CB CAFÉ DU COIN|2",
      "2026-01-05|-300|CB CAFÉ DU COIN|1",
    ]);
    expect(importKeys([cafe, cafe])).toEqual(keys.slice(0, 2));
  });
  it("signature de libellé sans dates, numéros ni accents", () => {
    expect(labelSignature("CB CARREFOUR 12/01 CARTE 4589")).toBe("CB CARREFOUR CARTE");
    expect(labelSignature("Prlv SEPA Électricité-de-France")).toBe(
      "PRLV SEPA ELECTRICITE DE FRANCE",
    );
  });
});
