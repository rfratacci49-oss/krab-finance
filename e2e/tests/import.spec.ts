import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";
import { accountRow, createAccount, eur, fillTransaction, goTo, signUp, txRow } from "./helpers";

/** Relevé en Windows-1252 : lignes d'introduction, puis Date;Libellé;Débit;Crédit (4 lignes). */
const FIXTURE = fileURLToPath(new URL("../fixtures/releve-test.csv", import.meta.url));
/** Relevé du livret en UTF-8 : le virement reçu à J+2 (+200,00) et des intérêts (+3,50). */
const LIVRET = fileURLToPath(new URL("../fixtures/releve-livret.csv", import.meta.url));

/** Ouvre l'import depuis la page Transactions et charge un relevé jusqu'à l'étape Vérification. */
async function loadStatement(
  page: Page,
  { file = FIXTURE, account = "Compte courant", lines = 4 } = {},
) {
  await goTo(page, "Transactions");
  await page.getByRole("link", { name: "Importer", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Importer un relevé" })).toBeVisible();

  await page.getByLabel("Compte de destination").selectOption({ label: account });
  await page.getByLabel("Fichier du relevé").setInputFiles(file);
  await expect(page.getByText(`Fichier prêt : ${file.split("/").at(-1)}`)).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();

  // Colonnes détectées automatiquement (en-tête éventuellement après des lignes d'introduction).
  await expect(page.getByRole("heading", { name: "Vérifie les colonnes" })).toBeVisible();
  const detected = page.getByRole("region", { name: "Colonnes détectées" });
  await expect(detected).toContainText("« Date »");
  await expect(detected).toContainText("JJ/MM/AAAA");
  await expect(detected).toContainText("« Libellé »");
  await expect(detected).toContainText("« Débit » / « Crédit »");
  await expect(page.getByText(`${lines} opérations lues.`)).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByRole("heading", { name: "Vérifie les opérations" })).toBeVisible();
}

const row = (page: Page, label: string) => page.getByRole("row").filter({ hasText: label });
/** Listes d'une ligne : nom accessible « Type, {libellé}, {date}, {montant} ». */
const field = (page: Page, kind: "Type" | "Catégorie" | "Compte lié", label: string) =>
  page.getByRole("combobox", { name: new RegExp(`^${kind}, ${label},`) });

test.describe("Import de relevé CSV", () => {
  test("détection des colonnes, doublon, transfert proposé, réimport, relevé du livret", async ({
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
    await expect(
      page.getByText("3 nouvelles, 1 doublon probable (non coché)", { exact: true }),
    ).toBeVisible();

    const librairie = row(page, "PRLV SEPA LIBRAIRIE");
    await expect(librairie).toContainText("Doublon probable");
    await expect(librairie).toContainText("Déjà saisie le");
    await expect(librairie).toContainText("Librairie");
    await expect(page.getByRole("checkbox", { name: "PRLV SEPA LIBRAIRIE" })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: "VIR SALAIRE NOVEMBRE" })).toBeChecked();
    await expect(field(page, "Type", "VIR SALAIRE NOVEMBRE")).toHaveValue("income");

    // Le virement cite le nom du livret : proposé d'office en Transfert vers ce compte.
    await expect(field(page, "Type", "VIR VERS LIVRET A")).toHaveValue("transfer");
    await expect(
      field(page, "Compte lié", "VIR VERS LIVRET A").locator("option:checked"),
    ).toHaveText("Vers Livret A");

    // Récapitulatif avant l'import : pas de double comptage du virement.
    await expect(
      page.getByText(
        `Tu vas importer 3 opérations : ${eur("4,20")} de dépenses, ${eur("2 150,00")} de revenus, ${eur("200,00")} de transferts.`,
        { exact: true },
      ),
    ).toBeVisible();

    await page.getByRole("button", { name: "Importer 3 opérations" }).click();
    await expect(page.getByRole("heading", { name: "Import terminé" })).toBeVisible();
    await expect(
      page.getByText("3 opérations créées, 1 doublon probable non importé", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Voir les transactions de novembre 2026" }),
    ).toHaveAttribute("href", /month=2026-11&accountId=/);

    // Réimport du même fichier : rien de nouveau (les clés hachées sont identiques).
    await loadStatement(page);
    await expect(
      page.getByText("1 doublon probable (non coché), 3 déjà importées", { exact: true }),
    ).toBeVisible();
    await expect(row(page, "VIR SALAIRE NOVEMBRE")).toContainText("Déjà importée");
    await expect(page.getByRole("checkbox", { name: "VIR SALAIRE NOVEMBRE" })).toBeDisabled();
    await expect(page.getByRole("checkbox", { name: "PRLV SEPA LIBRAIRIE" })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Importer 0 opération" })).toBeDisabled();

    // Relevé du livret : le virement reçu à J+2 est la jambe du transfert déjà importé.
    await loadStatement(page, { file: LIVRET, account: "Livret A", lines: 2 });
    await expect(
      page.getByText("1 nouvelle, 1 doublon probable (non coché)", { exact: true }),
    ).toBeVisible();
    await expect(row(page, "VIR RECU DE M KRAB")).toContainText("Déjà saisie le");
    await expect(page.getByRole("checkbox", { name: "VIR RECU DE M KRAB" })).not.toBeChecked();
    await expect(
      page.getByText(`Tu vas importer 1 opération : ${eur("3,50")} de revenus.`, { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Importer 1 opération" }).click();
    await expect(
      page.getByText("1 opération créée, 1 doublon probable non importé", { exact: true }),
    ).toBeVisible();

    // Soldes : 1 000 − 12,50 − 4,20 + 2 150 − 200 ; 500 + 200 + 3,50 (virement compté une fois).
    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("2 933,30"));
    await expect(accountRow(page, "Livret A")).toContainText(eur("703,50"));

    // Les opérations importées apparaissent dans les transactions.
    await goTo(page, "Transactions");
    await page.getByLabel("Toutes les périodes").check();
    await expect(txRow(page, "VIR SALAIRE NOVEMBRE")).toBeVisible();
    await expect(txRow(page, "CB BOULANGERIE DU MARCHÉ")).toBeVisible();
    await expect(txRow(page, "INTERETS CREDITEURS")).toBeVisible();
  });
});
