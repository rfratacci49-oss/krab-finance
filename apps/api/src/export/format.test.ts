import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { buildCsv, csvField, neutralizeFormula } from "./csv";
import { buildXlsx, columnName, date, escapeXml, excelSerial, money, month, text } from "./xlsx";

/** Lecture minimale d'une archive ZIP (répertoire central) pour vérifier son contenu. */
function unzip(buf: Buffer): Map<string, string> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const files = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const size = buf.readUInt32LE(p + 20);
    const rawSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString("utf8");
    const localNameLen = buf.readUInt16LE(local + 26);
    const data = buf.subarray(local + 30 + localNameLen, local + 30 + localNameLen + size);
    const raw = inflateRawSync(data);
    expect(raw.length).toBe(rawSize);
    files.set(name, raw.toString("utf8"));
    p += 46 + nameLen;
  }
  return files;
}

describe("CSV", () => {
  it("neutralise les formules (injection CSV)", () => {
    for (const v of [
      "=1+1",
      "+33 6",
      "-2",
      "@SUM(A1)",
      "\tx",
      "\rx",
      "\nx",
      "  =1+1",
      '"=1+1',
      "\u00A0=1",
      "\uFF1D1+1",
    ]) {
      expect(neutralizeFormula(v)).toBe(`'${v}`);
    }
    expect(neutralizeFormula("Loyer")).toBe("Loyer");
  });
  it('met entre guillemets les champs avec ; " ou saut de ligne', () => {
    expect(csvField("a;b")).toBe('"a;b"');
    expect(csvField('dit "oui"')).toBe('"dit ""oui"""');
    expect(csvField("l1\nl2")).toBe('"l1\nl2"');
    expect(csvField("simple")).toBe("simple");
    // Tableur réglé sur la virgule ou la tabulation : le champ reste une seule cellule.
    expect(csvField("Courses,=1+1")).toBe('"Courses,=1+1"');
    expect(csvField("a\tb")).toBe('"a\tb"');
  });
  it("format français : BOM, ;, virgule décimale, JJ/MM/AAAA, CRLF", () => {
    const csv = buildCsv(
      [
        { header: "Date", width: 10 },
        { header: "Libellé", width: 10 },
        { header: "Montant", width: 10 },
        { header: "Mois", width: 10 },
      ],
      [
        [date("2026-01-05"), text('=HYPERLINK("x")'), money(-123456n), month("2026-01")],
        [date("2026-12-31"), text(null), money(5n), { kind: "empty" }],
      ],
    );
    expect(csv).toBe(
      "\uFEFFDate;Libellé;Montant;Mois\r\n" +
        '05/01/2026;"\'=HYPERLINK(""x"")";-1234,56;01/2026\r\n' +
        "31/12/2026;;0,05;\r\n",
    );
  });
});

describe("XLSX", () => {
  it("noms de colonnes", () => {
    expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "AB", "ZZ", "AAA"]);
  });
  it("numéro de série Excel des dates", () => {
    expect(excelSerial("1900-03-01")).toBe(61);
    expect(excelSerial("2026-01-05")).toBe(46027);
  });
  it("échappe le XML et retire les caractères interdits", () => {
    expect(escapeXml('<a href="x">&</a>\u0001')).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;",
    );
  });
  it("produit un classeur valide : parties attendues, montants exacts, textes inline", async () => {
    const buf = await buildXlsx([
      {
        name: "Opérations",
        columns: [
          { header: "Date", width: 12 },
          { header: "Libellé", width: 20 },
          { header: "Montant", width: 12 },
        ],
        rows: [
          [date("2026-01-05"), text("=1+1 <b>"), money(-9_007_199_254_740_993n)],
          [date("2026-01-06"), text("Café"), money(-250n)],
        ],
      },
      { name: "Synthèse: [mois]", columns: [{ header: "Mois", width: 12 }], rows: [] },
    ]);
    const files = unzip(buf);
    expect([...files.keys()]).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/styles.xml",
      "xl/worksheets/sheet1.xml",
      "xl/worksheets/sheet2.xml",
    ]);
    const sheet = files.get("xl/worksheets/sheet1.xml")!;
    // Centimes > 2^53 : décimal exact, aucun arrondi flottant.
    expect(sheet).toContain('<c r="C2" s="3"><v>-90071992547409.93</v></c>');
    expect(sheet).toContain('<c r="C3" s="3"><v>-2.50</v></c>');
    expect(sheet).toContain('<c r="A2" s="2"><v>46027</v></c>');
    // Texte inline : jamais une formule (<f>), contenu échappé.
    expect(sheet).toContain('<t xml:space="preserve">=1+1 &lt;b&gt;</t>');
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain('<autoFilter ref="A1:C3"/>');
    // Nom d'onglet nettoyé (caractères interdits par Excel).
    expect(files.get("xl/workbook.xml")).toContain('name="Synthèse   mois "');
  });
});
