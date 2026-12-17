import { expect, test } from "@playwright/test";
import { createAccount, eur, goTo, signUp, statValue, txRow } from "./helpers";

test("projet : création avec catégories, dépense affectée et avancement", async ({ page }) => {
  await signUp(page);
  await createAccount(page, "Compte courant", "2 000,00");

  await goTo(page, "Projets");
  await page.getByRole("button", { name: "Nouveau projet" }).first().click();
  const form = page.getByRole("dialog", { name: "Nouveau projet" });
  await form.getByLabel("Nom", { exact: true }).fill("Vacances en Bretagne");
  await form.getByLabel("Budget cible (€)").fill("1 500,00");
  await form.getByLabel("Statut").selectOption({ label: "En cours" });
  for (const name of ["Transport", "Hébergement"]) {
    await form.getByRole("textbox", { name: "Nouvelle catégorie de projet" }).fill(name);
    await form.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(form.getByRole("button", { name: `Retirer ${name}` })).toBeVisible();
  }
  await form.getByRole("button", { name: "Créer le projet" }).click();

  // Redirection vers le détail du projet.
  await expect(page.getByRole("heading", { level: 1, name: "Vacances en Bretagne" })).toBeVisible();
  const progress = page.getByRole("region", { name: "Avancement" });
  await expect(progress).toContainText(eur("1 500,00"));
  const cats = page.getByRole("region", { name: "Par catégorie de projet" });
  // Les deux catégories saisies à la création sont présentes, à 0,00 €.
  for (const name of ["Transport", "Hébergement"]) {
    await expect(cats.getByRole("listitem").filter({ hasText: name })).toContainText(eur("0,00"));
  }

  // Dépense affectée au projet (projet pré-sélectionné), dans la catégorie « Hébergement ».
  await page.getByRole("button", { name: "Ajouter une dépense" }).click();
  const dialog = page.getByRole("dialog", { name: "Nouvelle dépense du projet" });
  await dialog.getByLabel("Montant (€)").fill("450,25");
  await dialog.getByLabel("Libellé").fill("Gîte Quiberon");
  await dialog.getByLabel("Catégorie", { exact: true }).selectOption({ label: "Vacances" });
  await expect(dialog.getByLabel("Projet (facultatif)")).toHaveValue(/.+/);
  await dialog.getByLabel("Catégorie de projet").selectOption({ label: "Hébergement" });
  await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect(txRow(page, "Gîte Quiberon")).toContainText(eur("-450,25"));
  await expect(txRow(page, "Gîte Quiberon")).toContainText("Vacances en Bretagne");

  // Avancement : 450,25 / 1 500,00 = 30,01 % → « 30 % », restant 1 049,75.
  await expect(
    progress.getByText("Dépensé", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("450,25"));
  await expect(progress).toContainText("30 % de la cible");
  await expect(
    progress.getByText("Restant", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("1 049,75"));
  await expect(
    page.getByRole("progressbar", { name: /Vacances en Bretagne : 30 %/ }),
  ).toBeVisible();
  const hebergement = cats.getByRole("listitem").filter({ hasText: "Hébergement" });
  await expect(hebergement).toContainText(eur("450,25"));
  await expect(hebergement).toContainText("30 % de la cible");
  await expect(cats.getByRole("listitem").filter({ hasText: "Transport" })).toContainText(
    eur("0,00"),
  );

  // La carte du projet dans la liste reflète le même avancement.
  await page.getByRole("link", { name: "Projets", exact: true }).first().click();
  const card = page
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: "Vacances en Bretagne" }) });
  await expect(card).toContainText(eur("450,25"));
  await expect(card).toContainText(`sur ${eur("1 500,00")}`);
  await expect(card).toContainText(`Restant ${eur("1 049,75")}`);

  // Une seule fois dans les dépenses globales (R18).
  await goTo(page, "Tableau de bord");
  await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("450,25"));
});
