import { type APIResponse, type Page, expect, test } from "@playwright/test";
import { MOBILE_URL, WEB_URL } from "../../playwright.config";
import { createAccount, eur } from "../helpers";

/**
 * Échéances récurrentes sur mobile (EPIC 9) : consultation, validation au montant ajusté,
 * « Ignorer » puis « Annuler », solde prévu fin de mois et marque « Prévue ».
 * Les règles se créent sur le Web ; pour ne pas dépendre de cette page, elles sont créées ici
 * par un appel tRPC direct, avec le cookie de session de l'inscription Web.
 */
const API_URL = process.env.API_URL ?? "http://localhost:3001";

async function signUpOnWeb(page: Page) {
  await page.goto(`${WEB_URL}/inscription`);
  await page.getByLabel("Prénom").fill("Mobile");
  await page.getByLabel("Email").fill(`e2e-recur-${Date.now()}-${Math.random()}@example.test`);
  await page.getByLabel("Mot de passe").fill("motdepasse-solide-123");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
}

/** Résultat d'un appel tRPC par lot (`?batch=1`, superjson : `{ "0": { json } }`). */
async function unwrap<T>(res: APIResponse): Promise<T> {
  expect(res.ok(), await res.text()).toBeTruthy();
  const body = (await res.json()) as { result: { data: { json: T } } }[];
  return body[0]!.result.data.json;
}

async function trpcQuery<T>(page: Page, path: string, input: unknown): Promise<T> {
  const batch = encodeURIComponent(JSON.stringify({ 0: { json: input } }));
  return unwrap<T>(
    await page.request.get(`${API_URL}/trpc/${path}?batch=1&input=${batch}`, {
      headers: { Origin: WEB_URL },
    }),
  );
}

async function trpcMutation<T>(page: Page, path: string, input: unknown): Promise<T> {
  return unwrap<T>(
    await page.request.post(`${API_URL}/trpc/${path}?batch=1`, {
      data: { 0: { json: input } },
      headers: { Origin: WEB_URL },
    }),
  );
}

/** Date du jour à Paris (« aujourd'hui » de l'API). */
function todayParis() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

async function createMonthlyExpense(page: Page, accountId: string, label: string, amount: string) {
  await trpcMutation(page, "recurring.create", {
    rule: { freq: "MONTHLY" },
    startDate: todayParis(),
    template: { type: "expense", accountId, amount, label },
  });
}

test.beforeEach(async ({ page }) => {
  await signUpOnWeb(page);
  await createAccount(page, "Compte courant", "1000,00");
});

test("sans règle, le mobile invite à créer les récurrences sur le Web", async ({ page }) => {
  await page.goto(MOBILE_URL);
  await expect(page.getByTestId("patrimoine")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("onglet-budgets").click();
  await expect(page.getByTestId("echeances-vide")).toContainText("depuis l'application Web");
});

test("valider une échéance au montant ajusté, ignorer puis annuler", async ({ page }) => {
  const accounts = await trpcQuery<{ id: string; name: string }[]>(page, "account.list", {});
  const accountId = accounts.find((a) => a.name === "Compte courant")!.id;
  await createMonthlyExpense(page, accountId, "Loyer", "650,00");
  await createMonthlyExpense(page, accountId, "Abonnement", "15,99");

  await page.goto(MOBILE_URL);
  await expect(page.getByTestId("patrimoine")).toContainText(eur("1000,00"), { timeout: 15_000 });
  // 1000 − 650 − 15,99 : les échéances prévues ne touchent que le prévisionnel.
  await expect(page.getByTestId("prevu-fin-de-mois")).toContainText(eur("334,01"));

  // Les échéances prévues (ce mois-ci et le suivant, déjà générées) sont marquées « Prévue ».
  await page.getByTestId("onglet-transactions").click();
  const loyerTx = page.locator('[data-testid^="transaction-"]').filter({ hasText: "Loyer" });
  await expect(loyerTx.first().getByTestId("badge-prevue")).toBeVisible();

  await page.getByTestId("onglet-budgets").click();
  const rows = page.locator('[data-testid^="echeance-"]');
  const loyer = rows.filter({ hasText: "Loyer" });
  const abonnement = rows.filter({ hasText: "Abonnement" });
  await expect(loyer).toContainText(eur("-650,00"));
  await expect(abonnement).toContainText(eur("-15,99"));

  // Ignorer, puis « Annuler » dans le Snackbar : l'échéance revient.
  await abonnement.locator('[data-testid^="ignorer-echeance-"]').click();
  await expect(abonnement).toHaveCount(0);
  await expect(page.getByTestId("snackbar")).toContainText("ignorée");
  await page.getByTestId("snackbar-action").click();
  await expect(abonnement).toContainText(eur("-15,99"));

  // Valider le loyer à 655,00 € (pavé numérique).
  await loyer.locator('[data-testid^="valider-echeance-"]').click();
  await expect(page.getByTestId("montant-echeance")).toContainText(eur("650,00"));
  for (let i = 0; i < "650,00".length; i++) await page.getByTestId("pave-effacer").click();
  for (const ch of "655") await page.getByTestId(`pave-${ch}`).click();
  await expect(page.getByTestId("montant-echeance")).toContainText(`Prévu : ${eur("650,00")}`);
  await page.getByTestId("confirmer-echeance").click();
  await expect(page.getByTestId("confirmer-echeance")).toHaveCount(0);
  await expect(page.getByTestId("snackbar")).toContainText(eur("-655,00"));
  await expect(loyer).toContainText("Validée");
  await expect(loyer).toContainText(eur("-655,00"));
  await expect(loyer.locator('[data-testid^="valider-echeance-"]')).toHaveCount(0);

  await page.getByTestId("onglet-soldes").click();
  await expect(page.getByTestId("patrimoine")).toContainText(eur("345,00"));
  await expect(page.getByTestId("prevu-fin-de-mois")).toContainText(eur("329,01"));
});
