import { type Locator, type Page, expect, test } from "@playwright/test";
import { accountRow, createAccount, eur, goTo, signUp, statValue } from "./helpers";

/** Navigation vers la page Récurrences (hors de `goTo`, dont la liste de sections est fermée). */
async function goToRecurrences(page: Page) {
  await page.getByRole("link", { name: "Récurrences", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Récurrences" })).toBeVisible();
}

/** Ligne d'une règle récurrente. */
function ruleRow(page: Page, label: string): Locator {
  return page
    .getByRole("list", { name: "Règles récurrentes" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: `Modifier ${label}` }) });
}

/** Bloc « Échéances du mois » et une de ses lignes. */
const upcomingBlock = (page: Page) => page.getByRole("region", { name: "Échéances du mois" });
const occurrence = (page: Page, label: string) =>
  upcomingBlock(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(label, { exact: true }) });

/** Ligne d'enveloppe du budget. */
function budgetLine(page: Page, name: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: `Modifier ${name}` }) });
}

/** Jour du mois courant tel que décrit par la règle (« le 1er », « le 18 »). */
function todayLabel() {
  const day = new Date().getDate();
  return day === 1 ? "1er" : String(day);
}

test.describe("Transactions récurrentes", () => {
  test.beforeEach(async ({ page }) => {
    await signUp(page);
    await createAccount(page, "Compte courant", "2 000,00");
    await createAccount(page, "Livret A", "100,00", "Livret réglementé");
  });

  test("loyer mensuel : prévu sans effet sur le solde, validé avec un montant ajusté", async ({
    page,
  }) => {
    await goToRecurrences(page);
    await expect(page.getByText("Aucune récurrence")).toBeVisible();
    await page.getByRole("button", { name: "Nouvelle récurrence" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Nouvelle récurrence" });
    await sheet.getByLabel("Montant (€)").fill("750,00");
    await sheet.getByLabel("Libellé").fill("Loyer");
    await sheet.getByLabel("Compte").selectOption({ label: "Compte courant" });
    await sheet.getByLabel("Catégorie", { exact: true }).selectOption({ label: "Logement" });
    await expect(sheet.getByLabel("Répétition")).toHaveValue("MONTHLY");
    // Date de début et jour du mois par défaut : aujourd'hui.
    await expect(sheet.getByRole("status")).toContainText(`Tous les mois le ${todayLabel()}`);
    await sheet.getByRole("button", { name: "Créer la récurrence" }).click();
    await expect(sheet).toBeHidden();

    const loyer = ruleRow(page, "Loyer");
    await expect(loyer).toContainText(`Tous les mois le ${todayLabel()}`);
    await expect(loyer).toContainText(eur("-750,00"));
    await expect(loyer).toContainText("Logement · Compte courant");
    await expect(loyer).toContainText("Active");
    await expect(loyer).toContainText("À valider");
    await expect(loyer).toContainText("Prochaine :");

    // Tableau de bord : échéance proposée, patrimoine réel inchangé, prévisionnel diminué.
    await goTo(page, "Tableau de bord");
    await expect(statValue(page, "Patrimoine total")).toHaveText(eur("2 100,00"));
    const indicators = page.getByRole("region", { name: "Indicateurs du mois" });
    await expect(indicators).toContainText(eur("1 350,00"));
    await expect(indicators).toContainText("Inclut les échéances prévues du mois.");
    await expect(occurrence(page, "Loyer")).toContainText(eur("-750,00"));

    // Budget : le loyer prévu n'est pas encore consommé.
    await goTo(page, "Budgets");
    await page.getByRole("button", { name: "Créer un budget vide" }).click();
    await page.getByRole("button", { name: "Ajouter une ligne" }).click();
    const lineDialog = page.getByRole("dialog", { name: "Nouvelle ligne de budget" });
    await lineDialog.getByLabel("Catégorie suivie").selectOption({ label: "Dépense · Logement" });
    await lineDialog.getByLabel("Montant prévu (€)").fill("800,00");
    await lineDialog.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(lineDialog).toBeHidden();
    const logement = budgetLine(page, "Logement");
    await expect(logement).toContainText(`Payé ${eur("0,00")} / ${eur("800,00")}`);

    const rent = occurrence(page, "Loyer");
    await expect(rent).toContainText("Prévue");
    await expect(rent).toContainText(eur("-750,00"));

    // Solde réel inchangé, solde prévisionnel affiché à côté.
    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("2 000,00"));
    await expect(accountRow(page, "Compte courant")).toContainText(
      `Fin de mois : ${eur("1 250,00")}`,
    );
    await expect(page.getByText(/inclut les échéances prévues du mois/)).toBeVisible();

    // Validation avec un montant ajusté.
    await goTo(page, "Budgets");
    await occurrence(page, "Loyer").getByRole("button", { name: "Valider Loyer" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Valider « Loyer » ?" });
    await expect(confirm.getByLabel("Montant réel (€)")).toHaveValue("750,00");
    await confirm.getByLabel("Montant réel (€)").fill("762,35");
    await confirm.getByRole("button", { name: "Valider", exact: true }).click();
    await expect(confirm).toBeHidden();
    await expect(page.getByRole("status")).toContainText(`« Loyer » validée : ${eur("-762,35")}`);

    await expect(occurrence(page, "Loyer")).toContainText("Validée");
    await expect(occurrence(page, "Loyer")).toContainText(eur("-762,35"));
    await expect(
      occurrence(page, "Loyer").getByRole("button", { name: "Valider Loyer" }),
    ).toHaveCount(0);
    await expect(logement).toContainText(`Payé ${eur("762,35")} / ${eur("800,00")}`);

    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("1 237,65"));
    await expect(accountRow(page, "Compte courant")).not.toContainText("Fin de mois");

    // Liste des transactions : le loyer validé n'est plus « Prévue ».
    await goTo(page, "Transactions");
    const tx = page
      .getByRole("listitem")
      .filter({ has: page.getByText("Loyer", { exact: true }) })
      .filter({ hasText: eur("-762,35") });
    await expect(tx).toBeVisible();
    await expect(tx).not.toContainText("Prévue");
  });

  test("transfert mensuel vers le livret, ignoré ce mois-ci", async ({ page }) => {
    await goToRecurrences(page);
    await page.getByRole("button", { name: "Nouvelle récurrence" }).first().click();
    const sheet = page.getByRole("dialog", { name: "Nouvelle récurrence" });
    await sheet.getByText("Transfert", { exact: true }).click();
    await expect(sheet.getByRole("radio", { name: "Transfert", exact: true })).toBeChecked();
    await sheet.getByLabel("Montant (€)").fill("200,00");
    await sheet.getByLabel("Libellé").fill("Épargne mensuelle");
    await sheet.getByLabel("Depuis").selectOption({ label: "Compte courant" });
    await sheet.getByLabel("Vers").selectOption({ label: "Livret A" });
    await sheet.getByRole("button", { name: "Créer la récurrence" }).click();
    await expect(sheet).toBeHidden();

    const rule = ruleRow(page, "Épargne mensuelle");
    await expect(rule).toContainText("Compte courant → Livret A");
    await expect(rule).toContainText(eur("200,00"));

    await goTo(page, "Budgets");
    const saving = occurrence(page, "Épargne mensuelle");
    await expect(saving).toContainText("Prévue");
    await expect(saving).toContainText("Compte courant → Livret A");
    await saving.getByRole("button", { name: "Ignorer Épargne mensuelle" }).click();
    await expect(page.getByRole("status")).toContainText("Échéance ignorée");
    await expect(saving).toHaveCount(0);

    // Aucun effet sur les soldes, et plus rien de prévu ce mois-ci.
    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("2 000,00"));
    await expect(accountRow(page, "Livret A")).toContainText(eur("100,00"));
    await expect(accountRow(page, "Compte courant")).not.toContainText("Fin de mois");

    // La règle reste active, avec une prochaine échéance le mois prochain.
    await goToRecurrences(page);
    await expect(rule).toContainText("Active");
    await expect(rule).toContainText("Prochaine :");
  });
});
