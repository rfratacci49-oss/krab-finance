import { type Locator, type Page, expect, test } from "@playwright/test";
import { createAccount, eur, signUp } from "./helpers";

/** Navigation par le menu principal vers une section hors de `goTo`. */
async function goToSection(page: Page, section: "Objectifs" | "Récurrences") {
  await page.getByRole("link", { name: section, exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: section })).toBeVisible();
}

/** Carte d'un objectif (groupe nommé par son titre). */
const goalCard = (page: Page, name: string): Locator =>
  page.getByRole("group", { name, exact: true });

/** Crée un objectif lié au livret depuis la page Objectifs. */
async function createGoal(page: Page, name: string, target: string, targetDate?: string) {
  await page.getByRole("button", { name: "Nouvel objectif" }).first().click();
  const sheet = page.getByRole("dialog", { name: "Nouvel objectif" });
  await sheet.getByLabel("Nom").fill(name);
  await sheet.getByLabel("Montant cible (€)").fill(target);
  if (targetDate) await sheet.getByLabel("Date cible (facultatif)").fill(targetDate);
  await expect(sheet.getByRole("radio", { name: "Sur un compte" })).toBeChecked();
  await sheet.getByLabel("Compte lié").selectOption({ label: "Livret A (Livret réglementé)" });
  await sheet.getByRole("button", { name: "Créer l'objectif" }).click();
  await expect(sheet).toBeHidden();
  await expect(goalCard(page, name)).toBeVisible();
}

/** 1er du même mois dans un an : 12 versements mensuels restants. */
function inOneYear() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const iso = `${now.getFullYear() + 1}-${month}-01`;
  const label = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(
    new Date(now.getFullYear() + 1, now.getMonth(), 1, 12),
  );
  return { iso, label };
}

test.describe("Objectifs d'épargne", () => {
  test("répartition du livret par priorité, inversion, virement mensuel programmé", async ({
    page,
  }) => {
    await signUp(page);
    await createAccount(page, "Compte courant", "2 000,00");
    await createAccount(page, "Livret A", "1 000,00", "Livret réglementé");

    await goToSection(page, "Objectifs");
    await expect(page.getByText("Aucun objectif", { exact: true })).toBeVisible();

    const deadline = inOneYear();
    await createGoal(page, "Voyage", "600,00", deadline.iso);
    await createGoal(page, "Précaution", "1 000,00");

    // Priorité 1 remplie d'abord, le reste du livret passe à la priorité 2.
    const voyage = goalCard(page, "Voyage");
    const precaution = goalCard(page, "Précaution");
    await expect(voyage).toContainText(`${eur("600,00")} sur ${eur("600,00")}`);
    await expect(voyage).toContainText("Atteint");
    await expect(voyage).toContainText("Compte lié : Livret A");
    await expect(precaution).toContainText(`${eur("400,00")} sur ${eur("1 000,00")}`);
    await expect(precaution).toContainText(`Reste ${eur("600,00")}`);
    await expect(precaution).toContainText("Sans échéance");
    await expect(page.getByRole("region", { name: "Répartition par compte" })).toContainText(
      `Livret A : ${eur("1 000,00")} dont ${eur("1 000,00")} affectés, ${eur("0,00")} libres`,
    );
    // Objectif atteint : aucun virement à programmer.
    await expect(
      voyage.getByRole("button", { name: "Programmer un virement mensuel" }),
    ).toHaveCount(0);

    // Inversion de la priorité : la répartition s'inverse.
    await precaution.getByRole("button", { name: "Monter Précaution" }).click();
    const order = page.getByRole("list", { name: "Objectifs par priorité" }).getByRole("listitem");
    await expect(order.first()).toContainText("Précaution");
    await expect(precaution).toContainText(`${eur("1 000,00")} sur ${eur("1 000,00")}`);
    await expect(precaution).toContainText("Atteint");
    await expect(voyage).toContainText(`${eur("0,00")} sur ${eur("600,00")}`);
    await expect(voyage).toContainText(`${eur("50,00")} par mois jusqu'en ${deadline.label}`);
    // Le focus reste sur la flèche utilisée (accessibilité clavier).
    await expect(precaution.getByRole("button", { name: "Descendre Précaution" })).toBeFocused();

    // Virement mensuel proposé puis programmé.
    await voyage.getByRole("button", { name: "Programmer un virement mensuel" }).click();
    const confirm = page.getByRole("alertdialog", { name: "Programmer un virement mensuel" });
    await expect(confirm).toContainText(`${eur("50,00")} par mois`);
    await expect(confirm).toContainText("Livret A");
    await expect(confirm).toContainText("Tous les mois le 1er");
    await expect(confirm.getByLabel("Depuis le compte")).toHaveValue(/.+/);
    await expect(confirm.getByLabel("Depuis le compte").locator("option:checked")).toHaveText(
      "Compte courant",
    );
    await confirm.getByRole("button", { name: "Programmer le virement" }).click();
    await expect(confirm).toBeHidden();
    await expect(
      page.getByRole("status").filter({ hasText: "Virement mensuel programmé" }),
    ).toBeVisible();

    await goToSection(page, "Récurrences");
    const rule = page
      .getByRole("list", { name: "Règles récurrentes" })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Modifier Épargne : Voyage" }) });
    await expect(rule).toContainText("Tous les mois le 1er");
    await expect(rule).toContainText(eur("50,00"));
    await expect(rule).toContainText("Compte courant → Livret A");
  });
});
