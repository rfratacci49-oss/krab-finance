import { expect, test } from "@playwright/test";
import {
  accountRow,
  addTransaction,
  createAccount,
  eur,
  goTo,
  signUp,
  statValue,
  txRow,
} from "./helpers";

test.describe("Tableau de bord", () => {
  test.beforeEach(async ({ page }) => {
    await signUp(page);
    await createAccount(page, "Compte courant", "1 000,00");
  });

  test("les indicateurs du mois correspondent aux saisies", async ({ page }) => {
    await goTo(page, "Tableau de bord");
    await expect(statValue(page, "Revenus du mois")).toHaveText(eur("0,00"));
    await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("0,00"));
    await expect(statValue(page, "Capacité d'épargne")).toHaveText(eur("0,00"));

    await addTransaction(page, {
      type: "Revenu",
      amount: "2 345,67",
      label: "Paie",
      category: "Salaire",
    });
    await addTransaction(page, {
      type: "Revenu",
      amount: "0,33",
      label: "Intérêts",
      category: "Autres revenus",
    });
    await addTransaction(page, { amount: "123,45", label: "Courses semaine", category: "Courses" });
    await addTransaction(page, {
      amount: "76,56",
      label: "Dîner",
      category: "Sorties & restaurants",
    });
    await addTransaction(page, { amount: "0,10", label: "Frais", category: "Divers" });
    // Remboursement : réduit la dépense, n'est pas un revenu (R10).
    await addTransaction(page, {
      type: "Remboursement",
      amount: "20,00",
      label: "Retour article",
      category: "Courses",
    });

    await goTo(page, "Tableau de bord");
    // Revenus : 2 345,67 + 0,33 = 2 346,00
    await expect(statValue(page, "Revenus du mois")).toHaveText(eur("2 346,00"));
    // Dépenses : 123,45 + 76,56 + 0,10 − 20,00 = 180,11
    await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("180,11"));
    // Capacité d'épargne : 2 346,00 − 180,11 = 2 165,89
    await expect(statValue(page, "Capacité d'épargne")).toHaveText(eur("2 165,89"));
    // Patrimoine : 1 000,00 + 2 346,00 − 200,11 + 20,00 = 3 165,89
    await expect(statValue(page, "Patrimoine total")).toHaveText(eur("3 165,89"));

    const byCategory = page.getByRole("region", { name: "Dépenses par catégorie" });
    await expect(byCategory.getByRole("link", { name: /Courses/ })).toContainText(eur("103,45"));
    await expect(byCategory.getByRole("link", { name: /Sorties & restaurants/ })).toContainText(
      eur("76,56"),
    );
    await expect(byCategory.getByRole("link", { name: /Divers/ })).toContainText(eur("0,10"));
  });

  test("un ajustement de solde depuis Comptes est exclu des dépenses et revenus", async ({
    page,
  }) => {
    await addTransaction(page, { amount: "50,00", label: "Essence", category: "Divers" });

    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("950,00"));
    await page.getByRole("button", { name: "Ajuster le solde de Compte courant" }).click();
    const sheet = page.getByRole("dialog", { name: "Ajuster le solde" });
    await expect(sheet).toContainText(eur("950,00"));
    await sheet.getByLabel("Solde réel constaté (€)").fill("912,37");
    await sheet.getByRole("button", { name: "Ajuster le solde" }).click();

    const confirm = page.getByRole("alertdialog", { name: "Confirmer l'ajustement ?" });
    await expect(confirm).toContainText(eur("950,00"));
    await expect(confirm).toContainText(eur("912,37"));
    await confirm.getByRole("button", { name: "Ajuster", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(
      `Ajustement de ${eur("-37,63")} enregistré`,
    );
    await expect(accountRow(page, "Compte courant")).toContainText(eur("912,37"));

    // Visible dans l'historique, avec l'écart exact.
    await goTo(page, "Transactions");
    const adjustment = page
      .getByRole("listitem")
      .filter({ hasText: "Ajustement · Compte courant" });
    await expect(adjustment).toHaveCount(1);
    await expect(adjustment).toContainText(eur("-37,63"));
    await expect(txRow(page, "Essence")).toContainText(eur("-50,00"));

    // Exclu des statistiques : seules les 50,00 € d'essence sont des dépenses.
    await goTo(page, "Tableau de bord");
    await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("50,00"));
    await expect(statValue(page, "Revenus du mois")).toHaveText(eur("0,00"));
    await expect(statValue(page, "Capacité d'épargne")).toHaveText(eur("-50,00"));
    await expect(statValue(page, "Patrimoine total")).toHaveText(eur("912,37"));
  });
});
