import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

const API_URL = process.env.API_URL ?? "http://localhost:3001";

test("widget de bureau : jeton montré une fois, utilisable, puis révoqué", async ({
  page,
  request,
}) => {
  const read = (token: string) =>
    request.get(`${API_URL}/api/widget/budget`, { headers: { Authorization: `Bearer ${token}` } });

  await signUp(page);
  await page.goto("/securite");
  const section = page.getByRole("region", { name: "Widget de bureau" });
  await expect(section.getByText("Aucun jeton actif.")).toBeVisible();

  await section.getByRole("button", { name: "Créer un jeton" }).click();
  const field = section.getByLabel("Ton nouveau jeton");
  await expect(field).toHaveValue(/^kfw_[\w-]{43}$/);
  const token = await field.inputValue();
  const res = await read(token);
  expect(res.status()).toBe(200);
  expect(await res.json()).toEqual({ leftToSpend: null, planned: null, currency: "EUR" });

  // Le jeton disparaît de la page et n'y revient pas après un rechargement.
  await section.getByRole("button", { name: "J'ai copié le jeton" }).click();
  await expect(field).toHaveCount(0);
  await page.reload();
  await expect(section.getByText(/^Jeton créé le/)).toBeVisible();
  expect(await page.content()).not.toContain(token);

  await section.getByRole("button", { name: /^Révoquer/ }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Révoquer" }).click();
  await expect(section.getByText("Aucun jeton actif.")).toBeVisible();
  expect((await read(token)).status()).toBe(401);
});
