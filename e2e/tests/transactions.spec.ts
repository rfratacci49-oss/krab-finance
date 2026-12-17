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

test.describe("Transactions", () => {
  test.beforeEach(async ({ page }) => {
    await signUp(page);
    await createAccount(page, "Compte courant", "1 000,00");
  });

  test("ajout d'une dépense et d'un revenu : signes et solde au centime", async ({ page }) => {
    await addTransaction(page, { amount: "12,34", label: "Boulangerie", category: "Courses" });
    await expect(txRow(page, "Boulangerie")).toContainText(eur("-12,34"));
    await expect(txRow(page, "Boulangerie")).toContainText("Courses · Compte courant");

    await addTransaction(page, {
      type: "Revenu",
      amount: "1 850,07",
      label: "Salaire décembre",
      category: "Salaire",
    });
    await expect(txRow(page, "Salaire décembre")).toContainText(eur("+1 850,07"));

    // 1 000,00 − 12,34 + 1 850,07 = 2 837,73
    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("2 837,73"));
  });

  test("dépense ventilée sur deux catégories : le reste à ventiler atteint 0", async ({ page }) => {
    await goTo(page, "Transactions");
    await page.getByRole("button", { name: "Nouvelle transaction" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Nouvelle transaction" });
    await dialog.getByLabel("Montant (€)").fill("100,01");
    await dialog.getByLabel("Libellé").fill("Hypermarché");
    await dialog.getByRole("button", { name: "Ventiler" }).click();

    const status = dialog.getByText(/Reste à ventiler|Ventilation complète|Montant invalide/);
    await expect(status).toHaveText(`Reste à ventiler : ${eur("100,01")}`);

    const line1 = dialog.getByRole("group", { name: "Ligne 1" });
    const line2 = dialog.getByRole("group", { name: "Ligne 2" });
    await line1.getByLabel("Montant", { exact: true }).fill("70,00");
    await line1.getByLabel("Catégorie").selectOption({ label: "Courses" });
    await expect(status).toHaveText(`Reste à ventiler : ${eur("30,01")}`);

    // Une ventilation incomplète est refusée.
    await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText(
      "La somme des ventilations doit égaler le montant",
    );

    await line2.getByLabel("Montant", { exact: true }).fill("30,01");
    await line2.getByLabel("Catégorie").selectOption({ label: "Shopping" });
    await expect(status).toHaveText("Ventilation complète");

    await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(dialog).toBeHidden();
    const row = txRow(page, "Hypermarché");
    await expect(row).toContainText("Ventilée (2)");
    await expect(row).toContainText(eur("-100,01"));

    // Une seule dépense dans les statistiques, répartie sur deux catégories.
    await goTo(page, "Tableau de bord");
    await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("100,01"));
    const byCategory = page.getByRole("region", { name: "Dépenses par catégorie" });
    await expect(byCategory.getByRole("link", { name: /Courses/ })).toContainText(eur("70,00"));
    await expect(byCategory.getByRole("link", { name: /Shopping/ })).toContainText(eur("30,01"));
  });

  test("suppression puis « Annuler » restaure la transaction et le solde", async ({ page }) => {
    await addTransaction(page, { amount: "45,90", label: "Pharmacie", category: "Santé" });

    await page.getByRole("button", { name: "Supprimer Pharmacie" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Supprimer cette transaction ?" });
    await expect(confirm).toContainText(eur("-45,90"));
    await confirm.getByRole("button", { name: "Supprimer" }).click();

    const toast = page.getByRole("status").filter({ hasText: "Transaction supprimée" });
    await expect(toast).toBeVisible();
    await expect(txRow(page, "Pharmacie")).toHaveCount(0);

    await toast.getByRole("button", { name: "Annuler" }).click();
    await expect(page.getByRole("status")).toContainText("Transaction restaurée");
    await expect(txRow(page, "Pharmacie")).toHaveCount(1);
    await expect(txRow(page, "Pharmacie")).toContainText(eur("-45,90"));

    await goTo(page, "Comptes");
    await expect(accountRow(page, "Compte courant")).toContainText(eur("954,10"));
  });

  test("duplication : copie à la date du jour, en attente", async ({ page }) => {
    await addTransaction(page, {
      amount: "9,99",
      label: "Abonnement musique",
      category: "Loisirs",
    });

    await page.getByRole("button", { name: "Dupliquer Abonnement musique" }).click();
    await expect(page.getByRole("status")).toContainText("Transaction dupliquée à la date du jour");

    const rows = txRow(page, "Abonnement musique");
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) await expect(row).toContainText(eur("-9,99"));
    // R5 : la copie est au statut « en attente », l'original reste pointé.
    await expect(rows.filter({ hasText: "En attente" })).toHaveCount(1);
  });

  test("recherche par libellé", async ({ page }) => {
    await addTransaction(page, { amount: "23,00", label: "Cinéma Pathé", category: "Loisirs" });
    await addTransaction(page, { amount: "61,20", label: "Plein carburant", category: "Divers" });

    await page.getByRole("searchbox", { name: "Rechercher une transaction" }).fill("pathé");
    await expect(txRow(page, "Plein carburant")).toHaveCount(0);
    await expect(txRow(page, "Cinéma Pathé")).toHaveCount(1);

    await page.getByRole("searchbox", { name: "Rechercher une transaction" }).fill("introuvable");
    await expect(page.getByText("Aucun résultat", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Effacer les filtres" }).click();
    await expect(txRow(page, "Plein carburant")).toHaveCount(1);
    await expect(txRow(page, "Cinéma Pathé")).toHaveCount(1);
  });

  test("transfert : déplace les soldes sans changer les dépenses ni les revenus", async ({
    page,
  }) => {
    await createAccount(page, "Livret A", "50,00", "Livret réglementé");
    await addTransaction(page, {
      amount: "80,00",
      label: "Restaurant",
      category: "Sorties & restaurants",
    });

    await goTo(page, "Tableau de bord");
    await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("80,00"));
    await expect(statValue(page, "Revenus du mois")).toHaveText(eur("0,00"));

    await goTo(page, "Transactions");
    await page.getByRole("button", { name: "Transfert" }).click();
    const dialog = page.getByRole("dialog", { name: "Nouveau transfert" });
    await dialog.getByLabel("Depuis").selectOption({ label: "Compte courant" });
    await dialog.getByLabel("Vers").selectOption({ label: "Livret A" });
    await dialog.getByLabel("Montant (€)").fill("250,55");
    await dialog.getByRole("button", { name: "Transférer" }).click();
    await expect(dialog).toBeHidden();

    // Sans filtre de compte, le transfert apparaît une seule fois, sans signe.
    const row = txRow(page, "Virement interne");
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Compte courant → Livret A");
    await expect(row).toContainText(eur("250,55"));

    await goTo(page, "Comptes");
    // 1 000,00 − 80,00 − 250,55 = 669,45 ; 50,00 + 250,55 = 300,55
    await expect(accountRow(page, "Compte courant")).toContainText(eur("669,45"));
    await expect(accountRow(page, "Livret A")).toContainText(eur("300,55"));

    await goTo(page, "Tableau de bord");
    await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("80,00"));
    await expect(statValue(page, "Revenus du mois")).toHaveText(eur("0,00"));
    await expect(statValue(page, "Patrimoine total")).toHaveText(eur("970,00"));
  });
});
