import { type Page, expect, test } from "@playwright/test";
import { MOBILE_URL, WEB_URL } from "../../playwright.config";
import { createAccount, eur } from "../helpers";

/**
 * Parcours mobile sur l'aperçu web de l'app Expo. L'utilisateur et son compte sont créés
 * sur le Web : le cookie de session (hôte localhost) est partagé avec l'aperçu mobile,
 * ce qui vérifie aussi que les deux applications lisent les mêmes données.
 */
async function signUpOnWeb(page: Page) {
  await page.goto(`${WEB_URL}/inscription`);
  await page.getByLabel("Prénom").fill("Mobile");
  await page.getByLabel("Email").fill(`e2e-mobile-${Date.now()}-${Math.random()}@example.test`);
  await page.getByLabel("Mot de passe").fill("motdepasse-solide-123");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
}

async function openMobile(page: Page) {
  await page.goto(MOBILE_URL);
  await expect(page.getByTestId("patrimoine")).toBeVisible({ timeout: 15_000 });
}

test.beforeEach(async ({ page }) => {
  await signUpOnWeb(page);
  await createAccount(page, "Compte courant", "1000,00");
});

test("ajout rapide en 3 gestes, visible dans les soldes et sur le Web", async ({ page }) => {
  await openMobile(page);
  await expect(page.getByTestId("patrimoine")).toContainText(eur("1000,00"));

  await page.getByTestId("onglet-ajouter").click();
  // Geste 1 : le montant au pavé numérique.
  for (const key of ["pave-1", "pave-2", "pave-virgule", "pave-5"])
    await page.getByTestId(key).click();
  await expect(page.getByTestId("montant")).toContainText("12,5");
  // Geste 2 : la catégorie. Geste 3 : enregistrer.
  await page.getByTestId("categorie-Courses").click();
  await page.getByTestId("enregistrer").click();
  await expect(page.getByTestId("confirmation")).toBeVisible();

  await page.getByTestId("onglet-soldes").click();
  await expect(page.getByTestId("patrimoine")).toContainText(eur("987,50"));

  // Même donnée côté Web, dans un autre onglet du même navigateur.
  const web = await page.context().newPage();
  await web.goto(`${WEB_URL}/transactions`);
  await expect(web.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
  await expect(web.locator("main")).toContainText(eur("-12,50"));
});

test("un montant vide est refusé", async ({ page }) => {
  await openMobile(page);
  await page.getByTestId("onglet-ajouter").click();
  await page.getByTestId("enregistrer").click();
  await expect(page.getByTestId("erreur-ajout")).toBeVisible();
});

test("modifier puis supprimer une transaction, avec annulation", async ({ page }) => {
  await openMobile(page);
  await page.getByTestId("onglet-ajouter").click();
  for (const key of ["pave-4", "pave-0"]) await page.getByTestId(key).click();
  await page.getByTestId("categorie-Courses").click();
  await page.getByTestId("enregistrer").click();
  await expect(page.getByTestId("confirmation")).toBeVisible();

  await page.getByTestId("onglet-transactions").click();
  const row = page.locator('[data-testid^="transaction-"]').first();
  await expect(row).toContainText(eur("-40,00"));
  await row.click();
  await page.getByTestId("champ-montant").fill("45,00");
  await page.getByTestId("enregistrer-modification").click();
  await expect(row).toContainText(eur("-45,00"));

  await row.click();
  await page.getByTestId("supprimer").click();
  await page.getByTestId("confirmer-suppression").click();
  await expect(page.locator('[data-testid^="transaction-"]')).toHaveCount(0);
  await page.getByTestId("snackbar-action").click();
  await expect(page.locator('[data-testid^="transaction-"]').first()).toContainText(eur("-45,00"));
});

test("budgets du mois : reste à dépenser", async ({ page }) => {
  await openMobile(page);
  await page.getByTestId("onglet-budgets").click();
  await expect(page.getByTestId("mois-precedent")).toBeVisible();
});
