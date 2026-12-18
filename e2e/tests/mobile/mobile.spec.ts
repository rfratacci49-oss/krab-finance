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

/** Saisit un montant au pavé numérique (« 12,5 » → 1, 2, virgule, 5). */
async function typeAmount(page: Page, amount: string) {
  for (const ch of amount)
    await page.getByTestId(ch === "," ? "pave-virgule" : `pave-${ch}`).click();
}

/** Première dépense par la grille complète (choix puis « Enregistrer ») : crée une « récente ». */
async function addFirstExpense(page: Page, amount: string, category: string) {
  await page.getByTestId("onglet-ajouter").click();
  await typeAmount(page, amount);
  await page.getByTestId(`categorie-${category}`).click();
  // La grille complète n'enregistre pas d'elle-même.
  await expect(page.getByTestId("confirmation")).toHaveCount(0);
  await page.getByTestId("enregistrer").click();
  await expect(page.getByTestId("confirmation")).toBeVisible();
  await expect(page.getByTestId(`recente-${category}`)).toBeVisible();
}

test("ajout rapide en 3 gestes, visible dans les soldes et sur le Web", async ({ page }) => {
  await openMobile(page);
  await expect(page.getByTestId("patrimoine")).toContainText(eur("1000,00"));
  await addFirstExpense(page, "40", "Courses");

  // Geste 1 : « + ». Geste 2 : le montant. Geste 3 : une catégorie récente → enregistré.
  await page.getByTestId("onglet-ajouter").click();
  await typeAmount(page, "12,5");
  await expect(page.getByTestId("montant")).toContainText(eur("12,50"));
  await page.getByTestId("recente-Courses").click();
  await expect(page.getByTestId("confirmation")).toContainText(eur("12,50"));
  await expect(page.getByTestId("montant")).toContainText(eur("0,00"));

  await page.getByTestId("onglet-soldes").click();
  await expect(page.getByTestId("patrimoine")).toContainText(eur("947,50"));

  // Même donnée côté Web, dans un autre onglet du même navigateur.
  const web = await page.context().newPage();
  await web.goto(`${WEB_URL}/transactions`);
  await expect(web.getByRole("heading", { level: 1, name: "Transactions" })).toBeVisible();
  await expect(web.locator("main")).toContainText(eur("-12,50"));
});

test("l'ajout rapide peut être annulé depuis la confirmation", async ({ page }) => {
  await openMobile(page);
  await addFirstExpense(page, "40", "Courses");

  await typeAmount(page, "7");
  await page.getByTestId("recente-Courses").click();
  await expect(page.getByTestId("confirmation")).toContainText(eur("7,00"));
  await page.getByTestId("annuler-ajout").click();
  await expect(page.getByTestId("ajout-annule")).toBeVisible();
  await expect(page.getByTestId("confirmation")).toHaveCount(0);

  await page.getByTestId("onglet-soldes").click();
  await expect(page.getByTestId("patrimoine")).toContainText(eur("960,00"));
  await page.getByTestId("onglet-transactions").click();
  await expect(page.locator('[data-testid^="transaction-"]')).toHaveCount(1);
});

test("sans montant, « Enregistrer » est désactivé et une récente est seulement choisie", async ({
  page,
}) => {
  await openMobile(page);
  await addFirstExpense(page, "40", "Courses");

  // Toucher le pavé referme la confirmation précédente ; le montant revient à vide.
  await typeAmount(page, "1");
  await page.getByTestId("pave-effacer").click();
  await expect(page.getByTestId("confirmation")).toHaveCount(0);
  await expect(page.getByTestId("enregistrer")).toBeDisabled();
  await page.getByTestId("recente-Courses").click();
  await expect(page.getByTestId("enregistrer")).toContainText("Courses");
  await expect(page.getByTestId("confirmation")).toHaveCount(0);
  await expect(page.getByTestId("enregistrer")).toBeDisabled();
});

test("modifier puis supprimer une transaction, avec annulation", async ({ page }) => {
  await openMobile(page);
  await addFirstExpense(page, "40", "Courses");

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
  // Budget du mois préparé sur le Web : une enveloppe Courses de 300,00 €.
  await page.getByRole("link", { name: "Budgets", exact: true }).first().click();
  await page.getByRole("button", { name: "Créer un budget vide" }).click();
  await page.getByRole("button", { name: "Ajouter une ligne" }).click();
  const dialog = page.getByRole("dialog", { name: "Nouvelle ligne de budget" });
  await dialog.getByLabel("Catégorie suivie").selectOption({ label: "Dépense · Courses" });
  await dialog.getByLabel("Montant prévu (€)").fill("300,00");
  await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(dialog).toBeHidden();

  await openMobile(page);
  await addFirstExpense(page, "120,45", "Courses");
  // Reste de l'enveloppe affiché dans la confirmation (parcours P1).
  await expect(page.getByTestId("confirmation-reste")).toContainText(eur("179,55"));

  await page.getByTestId("onglet-budgets").click();
  await expect(page.getByTestId("mois-precedent")).toBeVisible();
  await expect(page.getByTestId("reste-a-depenser")).toContainText(eur("179,55"));
  await expect(page.getByTestId("reste-a-depenser")).toContainText(
    `${eur("120,45")} dépensés sur ${eur("300,00")} prévus`,
  );
  await expect(page.getByTestId("budget-Courses")).toContainText(`Reste ${eur("179,55")}`);
});
