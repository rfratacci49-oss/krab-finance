import { expect, test } from "@playwright/test";

test("inscription, création de comptes et patrimoine en centimes exacts", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/connexion$/);

  await page.getByRole("link", { name: "S'inscrire" }).click();
  await page.getByLabel("Prénom").fill("Krab");
  await page.getByLabel("Email").fill(`e2e-${Date.now()}@example.test`);
  await page.getByLabel("Mot de passe").fill("motdepasse-solide-123");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();

  await page.getByRole("link", { name: "Comptes" }).first().click();
  for (const [name, balance] of [
    ["Compte principal", "1 250,10"],
    ["Livret A", "0,20"],
  ] as const) {
    await page.getByRole("button", { name: "Nouveau compte" }).click();
    await page.getByLabel("Nom du compte").fill(name);
    await page.getByLabel("Solde initial (€)").fill(balance);
    await page.getByRole("button", { name: "Créer le compte" }).click();
    await expect(page.getByRole("listitem").getByText(name, { exact: true })).toBeVisible();
  }

  await page.getByRole("link", { name: "Tableau de bord" }).first().click();
  // 1 250,10 + 0,20 = 1 250,30 exactement (pas d'erreur de flottant)
  await expect(page.getByText(/1\s250,30\s€/)).toBeVisible();
});
