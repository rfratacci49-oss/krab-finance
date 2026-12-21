import { expect, test } from "@playwright/test";
import { createAccount, eur, goTo, signUp, statValue, txRow } from "./helpers";

test("projet : dépenses prévues, achat rattaché, avancement puis suppression", async ({ page }) => {
  await signUp(page);
  await createAccount(page, "Compte courant", "2 000,00");

  await goTo(page, "Projets et enveloppes");
  await page.getByRole("button", { name: "Nouveau projet" }).first().click();
  const form = page.getByRole("dialog", { name: "Nouveau projet" });
  await form.getByLabel("Nom", { exact: true }).fill("Déménagement");
  await form.getByLabel("Statut").selectOption({ label: "En cours" });
  for (const [name, amount] of [
    ["Canapé", "80"],
    ["Four", "249,99"],
  ] as const) {
    await form.getByRole("textbox", { name: "Nom de la dépense prévue" }).fill(name);
    await form.getByRole("textbox", { name: "Montant prévu (€)" }).fill(amount);
    await form.getByRole("button", { name: "Ajouter", exact: true }).click();
    await expect(form.getByRole("button", { name: `Retirer ${name}` })).toBeVisible();
  }
  await expect(form).toContainText(eur("329,99"));
  await form.getByRole("button", { name: "Créer le projet" }).click();

  // Redirection vers le détail du projet : le budget est la somme des dépenses prévues.
  await expect(page.getByRole("heading", { level: 1, name: "Déménagement" })).toBeVisible();
  const progress = page.getByRole("region", { name: "Avancement" });
  await expect(
    progress.getByText("Total prévu", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("329,99"));
  const planned = page.getByRole("region", { name: "Dépenses prévues" });
  const canape = planned.getByRole("listitem").filter({ hasText: "Canapé" });
  await expect(canape).toContainText("À payer");

  // Ajout d'une dépense prévue depuis le détail.
  await planned.getByRole("textbox", { name: "Nom de la dépense prévue" }).fill("Rideaux");
  await planned.getByRole("textbox", { name: "Montant prévu (€)" }).fill("20");
  await planned.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(planned.getByRole("listitem").filter({ hasText: "Rideaux" })).toBeVisible();
  await expect(
    progress.getByText("Total prévu", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("349,99"));

  // Achat du canapé : saisie pré-remplie depuis la dépense prévue.
  await canape.getByRole("button", { name: "Enregistrer l'achat : Canapé" }).click();
  const dialog = page.getByRole("dialog", { name: "Nouvelle dépense du projet" });
  await expect(dialog.getByLabel("Libellé")).toHaveValue("Canapé");
  await expect(dialog.getByLabel("Montant (€)")).toHaveValue("80,00");
  await dialog.getByLabel("Montant (€)").fill("95");
  await dialog.getByLabel("Libellé").fill("Canapé IKEA");
  await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(dialog).toBeHidden();

  await expect(txRow(page, "Canapé IKEA")).toContainText(eur("-95,00"));
  await expect(canape).toContainText("Dépassé");
  await expect(canape).toContainText(`payé ${eur("95,00")}`);
  await expect(
    progress.getByText("Dépensé", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("95,00"));
  await expect(
    progress.getByText("Restant", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("254,99"));

  // Une seule fois dans les dépenses globales (R18).
  await goTo(page, "Tableau de bord");
  await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("95,00"));

  // Suppression du projet : l'opération reste.
  await goTo(page, "Projets et enveloppes");
  await page.getByRole("link", { name: "Déménagement" }).click();
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await page.getByRole("button", { name: "Supprimer le projet" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "Projets et enveloppes" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Déménagement" })).toHaveCount(0);
  await goTo(page, "Tableau de bord");
  await expect(statValue(page, "Dépenses du mois")).toHaveText(eur("95,00"));
});

test("enveloppe : réserve sans date, rangée à part des projets, convertible en projet", async ({
  page,
}) => {
  await signUp(page);
  await createAccount(page, "Compte courant", "1 000,00");

  await goTo(page, "Projets et enveloppes");
  await page.getByRole("button", { name: "Nouvelle enveloppe" }).first().click();
  const form = page.getByRole("dialog", { name: "Nouvelle enveloppe" });
  // Ni dates ni statut : une enveloppe est utilisable n'importe quand.
  await expect(form.getByLabel("Début")).toHaveCount(0);
  await expect(form.getByLabel("Statut")).toHaveCount(0);
  await form.getByLabel("Nom", { exact: true }).fill("Cadeaux");
  await form.getByRole("textbox", { name: "Nom du montant réservé" }).fill("Anniversaires");
  await form.getByRole("textbox", { name: "Montant réservé (€)" }).fill("200");
  await form.getByRole("button", { name: "Ajouter", exact: true }).click();
  await form.getByRole("button", { name: "Créer l'enveloppe" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Cadeaux" })).toBeVisible();
  await expect(page.getByText("Réserve disponible à tout moment")).toBeVisible();
  const progress = page.getByRole("region", { name: "Avancement" });
  await expect(
    progress.getByText("Réserve", { exact: true }).locator("xpath=following-sibling::p[1]"),
  ).toHaveText(eur("200,00"));

  // Rangée dans la section Enveloppes, pas dans Projets.
  await goTo(page, "Projets et enveloppes");
  const envelopes = page.getByRole("region", { name: "Enveloppes" });
  await expect(envelopes.getByRole("link", { name: "Cadeaux" })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Projets", exact: true })
      .getByRole("link", { name: "Cadeaux" }),
  ).toHaveCount(0);

  // Conversion en projet : elle passe dans la section Projets.
  await envelopes.getByRole("link", { name: "Cadeaux" }).click();
  await page.getByLabel("Type").selectOption({ label: "Projet" });
  await expect(page.getByText("Type : Projet")).toBeVisible();
  await expect(progress.getByText("Total prévu", { exact: true })).toBeVisible();
});
