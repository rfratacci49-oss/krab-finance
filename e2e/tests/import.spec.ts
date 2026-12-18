import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";
import { createAccount, fillTransaction, goTo, signUp, txRow } from "./helpers";

/** Relevé en Windows-1252 : lignes d'introduction, puis Date;Libellé;Débit;Crédit (4 lignes). */
const FIXTURE = fileURLToPath(new URL("../fixtures/releve-test.csv", import.meta.url));

/** Ouvre l'import depuis la page Transactions et charge le relevé jusqu'à l'étape Vérification. */
async function loadStatement(page: Page) {
  await goTo(page, "Transactions");
  await page.getByRole("link", { name: "Importer", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Importer un relevé" })).toBeVisible();

  await page.getByLabel("Compte de destination").selectOption({ label: "Compte courant" });
  await page.getByLabel("Fichier du relevé").setInputFiles(FIXTURE);
  await expect(page.getByText("Fichier prêt : releve-test.csv")).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();

  // Colonnes détectées automatiquement (en-tête après les lignes d'introduction).
  await expect(page.getByRole("heading", { name: "Vérifie les colonnes" })).toBeVisible();
  const detected = page.getByRole("region", { name: "Colonnes détectées" });
  await expect(detected).toContainText("« Date »");
  await expect(detected).toContainText("JJ/MM/AAAA");
  await expect(detected).toContainText("« Libellé »");
  await expect(detected).toContainText("« Débit » / « Crédit »");
  await expect(page.getByText("4 opérations lues.")).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByRole("heading", { name: "Vérifie les opérations" })).toBeVisible();
}

const row = (page: Page, label: string) => page.getByRole("row").filter({ hasText: label });

test.describe("Import de relevé CSV", () => {
  test("détection des colonnes, doublon, transfert, puis réimport sans doublon", async ({
    page,
  }) => {
    await signUp(page);
    await createAccount(page, "Compte courant", "1 000,00");
    await createAccount(page, "Livret A", "500,00", "Livret réglementé");

    // Dépense saisie à la main, présente aussi dans le relevé (doublon attendu).
    await goTo(page, "Transactions");
    await page.getByRole("button", { name: "Nouvelle transaction" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Nouvelle transaction" });
    await fillTransaction(dialog, {
      amount: "12,50",
      label: "Librairie",
      account: "Compte courant",
    });
    await dialog.getByLabel("Date").fill("2026-11-03");
    await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(dialog).toBeHidden();

    // Premier import.
    await loadStatement(page);
    await expect(page.getByText("3 nouvelles, 1 doublon probable", { exact: true })).toBeVisible();

    const librairie = row(page, "PRLV SEPA LIBRAIRIE");
    await expect(librairie).toContainText("Déjà saisie le");
    await expect(librairie).toContainText("Librairie");
    await expect(page.getByRole("checkbox", { name: "PRLV SEPA LIBRAIRIE" })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: "VIR SALAIRE NOVEMBRE" })).toBeChecked();
    await expect(page.getByRole("combobox", { name: "Type : VIR SALAIRE NOVEMBRE" })).toHaveValue(
      "income",
    );

    // Le virement vers le livret est un transfert, pas une dépense.
    const virement = row(page, "VIR VERS LIVRET A");
    await virement
      .getByRole("combobox", { name: "Type : VIR VERS LIVRET A" })
      .selectOption({ label: "Transfert" });
    await virement
      .getByRole("combobox", { name: "Autre compte : VIR VERS LIVRET A" })
      .selectOption({ label: "Livret A" });

    await page.getByRole("button", { name: "Importer 3 opérations" }).click();
    await expect(page.getByRole("heading", { name: "Import terminé" })).toBeVisible();
    await expect(page.getByText("3 opérations créées", { exact: true })).toBeVisible();

    // Réimport du même fichier : rien de nouveau.
    await loadStatement(page);
    await expect(
      page.getByText("1 doublon probable, 3 déjà importées", { exact: true }),
    ).toBeVisible();
    await expect(row(page, "VIR SALAIRE NOVEMBRE")).toContainText("Déjà importée");
    await expect(page.getByRole("checkbox", { name: "VIR SALAIRE NOVEMBRE" })).toBeDisabled();
    await expect(page.getByRole("checkbox", { name: "PRLV SEPA LIBRAIRIE" })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Importer 0 opération" })).toBeDisabled();

    // Les opérations importées apparaissent dans les transactions.
    await goTo(page, "Transactions");
    await page.getByLabel("Toutes les périodes").check();
    await expect(txRow(page, "VIR SALAIRE NOVEMBRE")).toBeVisible();
    await expect(txRow(page, "CB BOULANGERIE DU MARCHÉ")).toBeVisible();
  });
});
