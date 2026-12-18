import { readFile } from "node:fs/promises";
import { type Page, expect, test } from "@playwright/test";
import { addTransaction, createAccount, signUp } from "./helpers";

/** Bornes du mois courant en heure locale (préréglage « Ce mois-ci »). */
function thisMonth() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0, 12);
  const ym = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
  return { from: `${ym}-01`, to: `${ym}-${pad(last.getDate())}` };
}

/** Ouvre le panneau d'export, choisit le format et télécharge le fichier. */
async function exportAs(page: Page, format: "Excel (.xlsx)" | "CSV") {
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Exporter les opérations" });
  await expect(dialog.getByLabel("Période")).toHaveValue("this-month");
  await expect(dialog.getByLabel("Compte")).toHaveValue("");
  // Le bouton radio est visuellement masqué (sr-only) : on clique son libellé.
  await dialog.getByText(format, { exact: true }).click();
  await expect(dialog.getByRole("radio", { name: format, exact: true })).toBeChecked();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    dialog.getByRole("button", { name: "Télécharger" }).click(),
  ]);
  await expect(page.getByText("Export téléchargé", { exact: true }).last()).toBeVisible();
  await expect(dialog).toBeHidden();
  return download;
}

test.describe("Export Excel / CSV", () => {
  test("export CSV puis Excel des opérations du mois", async ({ page }) => {
    await signUp(page);
    await createAccount(page, "Compte courant", "1 000,00");
    await addTransaction(page, { amount: "12,50", label: "Librairie du coin" });

    const { from, to } = thisMonth();

    const csv = await exportAs(page, "CSV");
    expect(csv.suggestedFilename()).toBe(`krab-finance-operations-${from}-au-${to}.csv`);
    const csvPath = await csv.path();
    const content = await readFile(csvPath, "utf8");
    expect(content).toContain("Librairie du coin");
    expect(content).toContain("-12,50");

    const xlsx = await exportAs(page, "Excel (.xlsx)");
    expect(xlsx.suggestedFilename()).toBe(`krab-finance-operations-${from}-au-${to}.xlsx`);
    const bytes = await readFile(await xlsx.path());
    // Un classeur .xlsx est une archive ZIP : signature « PK ».
    expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");
  });
});
