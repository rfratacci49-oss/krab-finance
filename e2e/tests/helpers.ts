import { type Locator, type Page, expect } from "@playwright/test";

/**
 * Outils partagés par les parcours E2E. Chaque test crée son propre utilisateur :
 * aucune donnée n'est partagée entre tests, ils restent indépendants et parallélisables.
 */

let counter = 0;

/**
 * Montant tel qu'affiché par `formatMoney` : « 1 250,10 € » (espace fine insécable, puis insécable).
 * Un montant négatif (« -12,34 » ou « −12,34 ») est rendu avec le vrai signe moins U+2212 ;
 * le « + » explicite est conservé.
 */
export function eur(amount: string): string {
  const first = amount[0];
  const [sign, rest] =
    first === "-" || first === "\u2212"
      ? ["\u2212", amount.slice(1)]
      : first === "+"
        ? ["+", amount.slice(1)]
        : ["", amount];
  const [units, decimals] = rest.replace(/\s/g, "").split(",") as [string, string];
  return `${sign}${units.replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f")},${decimals}\u00a0€`;
}

/** Inscrit un nouvel utilisateur et arrive sur le tableau de bord. */
export async function signUp(page: Page, firstName = "Krab") {
  await page.goto("/inscription");
  await page.getByLabel("Prénom").fill(firstName);
  await page.getByLabel("Email").fill(`e2e-${Date.now()}-${process.pid}-${++counter}@example.test`);
  await page.getByLabel("Mot de passe").fill("motdepasse-solide-123");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page.getByRole("heading", { name: "Tableau de bord" })).toBeVisible();
}

/** Navigation par le menu principal. */
export async function goTo(
  page: Page,
  section: "Tableau de bord" | "Transactions" | "Budgets" | "Projets et enveloppes" | "Comptes",
) {
  await page.getByRole("link", { name: section, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
}

/** Crée un compte depuis la page Comptes (on y reste). */
export async function createAccount(
  page: Page,
  name: string,
  initialBalance: string,
  type?: string,
) {
  await goTo(page, "Comptes");
  await page.getByRole("button", { name: "Nouveau compte" }).click();
  await page.getByLabel("Nom du compte").fill(name);
  if (type) await page.getByLabel("Type").selectOption({ label: type });
  await page.getByLabel("Solde initial (€)").fill(initialBalance);
  await page.getByRole("button", { name: "Créer le compte" }).click();
  await expect(accountRow(page, name)).toBeVisible();
}

/** Ligne d'un compte dans la page Comptes. */
export function accountRow(page: Page, name: string): Locator {
  return page.getByRole("listitem").filter({ has: page.getByRole("link", { name, exact: true }) });
}

export interface TxInput {
  type?: "Dépense" | "Revenu" | "Remboursement";
  amount: string;
  label: string;
  category?: string;
  account?: string;
  /** Nom du projet ou de l'enveloppe, tel qu'affiché dans la liste. */
  project?: string;
}

/** Remplit le formulaire de transaction ouvert dans `dialog` (sans le valider). */
export async function fillTransaction(dialog: Locator, tx: TxInput) {
  if (tx.type && tx.type !== "Dépense") {
    // Le bouton radio est visuellement masqué (sr-only) : on clique son libellé.
    await dialog.getByText(tx.type, { exact: true }).click();
    await expect(dialog.getByRole("radio", { name: tx.type, exact: true })).toBeChecked();
  }
  await dialog.getByLabel("Montant (€)").fill(tx.amount);
  await dialog.getByLabel("Libellé").fill(tx.label);
  if (tx.account) await dialog.getByLabel("Compte").selectOption({ label: tx.account });
  if (tx.category) {
    await dialog.getByLabel("Catégorie", { exact: true }).selectOption({ label: tx.category });
  }
  if (tx.project) {
    await dialog.getByLabel("Projet ou enveloppe (facultatif)").selectOption({ label: tx.project });
  }
}

/** Ajoute une transaction depuis la page Transactions (on y reste). */
export async function addTransaction(page: Page, tx: TxInput) {
  await goTo(page, "Transactions");
  await page.getByRole("button", { name: "Nouvelle transaction" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Nouvelle transaction" });
  await fillTransaction(dialog, tx);
  await dialog.getByRole("button", { name: "Ajouter", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(txRow(page, tx.label).first()).toBeVisible();
}

/** Ligne d'une transaction (liste groupée par jour). */
export function txRow(page: Page, label: string): Locator {
  return page.getByRole("listitem").filter({ has: page.getByText(label, { exact: true }) });
}

/** Carte d'indicateur du tableau de bord (« Revenus du mois »…) : sa valeur affichée. */
export function statValue(page: Page, label: string): Locator {
  return page
    .getByRole("region", { name: "Indicateurs du mois" })
    .getByText(label, { exact: true })
    .locator("xpath=following-sibling::p[1]");
}
