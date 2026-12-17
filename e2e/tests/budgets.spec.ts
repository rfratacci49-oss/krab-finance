import { type Locator, type Page, expect, test } from "@playwright/test";
import { addTransaction, createAccount, eur, goTo, signUp } from "./helpers";

/** Ligne d'enveloppe identifiée par son nom. */
function budgetLine(page: Page, name: string): Locator {
  return page
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) })
    .filter({ has: page.getByRole("button", { name: `Modifier ${name}` }) });
}

/** Valeur d'une colonne (Prévu / Report / Restant) d'une ligne de budget. */
function lineValue(line: Locator, column: "Prévu" | "Report" | "Restant"): Locator {
  return line
    .getByRole("term")
    .filter({ hasText: column })
    .locator("xpath=following-sibling::dd[1]");
}

/** Valeur d'une carte du récapitulatif du mois. */
function summaryValue(page: Page, label: string): Locator {
  return page
    .getByRole("region", { name: "Récapitulatif du mois" })
    .getByText(label, { exact: true })
    .locator("xpath=ancestor::div[2]/p[1]");
}

async function addLine(page: Page, category: string, planned: string) {
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  const dialog = page.getByRole("dialog", { name: "Nouvelle ligne de budget" });
  await dialog.getByLabel("Catégorie suivie").selectOption({ label: category });
  await dialog.getByLabel("Montant prévu (€)").fill(planned);
  await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("budget du mois : lignes, consommé, restant, dépassement et reprise sur le mois suivant", async ({
  page,
}) => {
  await signUp(page);
  await createAccount(page, "Compte courant", "500,00");

  await goTo(page, "Budgets");
  await page.getByRole("button", { name: "Créer un budget vide" }).click();
  await expect(page.getByText("Aucune ligne de budget")).toBeVisible();

  await addLine(page, "Revenu · Salaire", "2 100,00");
  await addLine(page, "Dépense · Logement", "750,50");
  await addLine(page, "Dépense · Courses", "300,00");

  const salaire = budgetLine(page, "Salaire");
  const logement = budgetLine(page, "Logement");
  const courses = budgetLine(page, "Courses");
  await expect(
    page.getByRole("region", { name: "Revenus", exact: true }).getByRole("listitem"),
  ).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Charges fixes", exact: true })).toContainText(
    "Logement",
  );
  await expect(page.getByRole("region", { name: "Dépenses variables", exact: true })).toContainText(
    "Courses",
  );
  await expect(lineValue(salaire, "Prévu")).toHaveText(eur("2 100,00"));
  await expect(lineValue(logement, "Prévu")).toHaveText(eur("750,50"));
  await expect(lineValue(courses, "Restant")).toHaveText(eur("300,00"));

  // Revenus prévus 2 100,00 − charges fixes 750,50 = reste à vivre 1 349,50
  await expect(summaryValue(page, "Revenus prévus")).toHaveText(eur("2 100,00"));
  await expect(summaryValue(page, "Charges fixes")).toHaveText(eur("750,50"));
  await expect(summaryValue(page, "Reste à vivre")).toHaveText(eur("1 349,50"));
  await expect(summaryValue(page, "Reste à dépenser")).toHaveText(eur("300,00"));
  // Reste à affecter : 2 100,00 − 750,50 − 300,00 = 1 049,50 (objectif 0 €).
  await expect(summaryValue(page, "Reste à affecter")).toHaveText(eur("1 049,50"));

  // Une dépense met à jour le consommé et le restant de l'enveloppe.
  await addTransaction(page, { amount: "120,45", label: "Supermarché", category: "Courses" });
  await goTo(page, "Budgets");
  await expect(courses).toContainText(`Dépensé ${eur("120,45")} / ${eur("300,00")}`);
  await expect(lineValue(courses, "Restant")).toHaveText(eur("179,55"));
  await expect(summaryValue(page, "Reste à dépenser")).toHaveText(eur("179,55"));
  await expect(courses.getByText("Dépassé")).toHaveCount(0);

  // Deuxième dépense : 120,45 + 200,00 = 320,45 > 300,00 → dépassement de 20,45 (106,8 % affiché 107 %).
  await addTransaction(page, { amount: "200,00", label: "Marché", category: "Courses" });
  await goTo(page, "Budgets");
  await expect(courses).toContainText(`Dépensé ${eur("320,45")} / ${eur("300,00")}`);
  await expect(lineValue(courses, "Restant")).toHaveText(eur("-20,45"));
  await expect(courses.getByText("Dépassé", { exact: true })).toBeVisible();
  await expect(courses.getByRole("progressbar")).toHaveAccessibleName(/Courses : 107 %/);
  // Le salaire non encore reçu et le loyer non payé ne sont pas en dépassement.
  await expect(logement.getByText("Dépassé")).toHaveCount(0);

  // Mois suivant : « Reprendre le mois précédent » copie les lignes, pas les dépenses.
  await page.getByRole("button", { name: "Mois suivant" }).click();
  await expect(page.getByText(/Pas encore de budget pour/)).toBeVisible();
  await page.getByRole("button", { name: "Reprendre le mois précédent" }).click();
  await expect(page.getByRole("status")).toContainText("3 lignes reprises");

  await expect(lineValue(salaire, "Prévu")).toHaveText(eur("2 100,00"));
  await expect(lineValue(logement, "Prévu")).toHaveText(eur("750,50"));
  await expect(lineValue(courses, "Prévu")).toHaveText(eur("300,00"));
  await expect(courses).toContainText(`Dépensé ${eur("0,00")} / ${eur("300,00")}`);
  await expect(lineValue(courses, "Restant")).toHaveText(eur("300,00"));
  await expect(courses.getByText("Dépassé")).toHaveCount(0);
  await expect(summaryValue(page, "Reste à vivre")).toHaveText(eur("1 349,50"));
});
