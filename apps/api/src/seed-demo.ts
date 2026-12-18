/**
 * Données de démonstration inspirées du fichier « Maîtrise Budget.xlsx » (montants de janvier).
 * Usage : pnpm --filter @krab/api seed:demo  → compte demo@krab.local (mot de passe affiché).
 * Développement local uniquement.
 */
import { createDb } from "@krab/db";
import { addMonths, monthKeyOf } from "@krab/domain";
import { createAuth } from "./auth";
import { loadEnv } from "./env";
import { createRateLimiter, rateLimitConfigFor } from "./rate-limit";
import { appRouter } from "./router";
import type { Context } from "./trpc";

const env = loadEnv();
if (env.NODE_ENV === "production") throw new Error("Seed de démonstration interdit en production");
const { db, client } = createDb(env.DATABASE_URL);
const auth = createAuth(db, env);

const email = "demo@krab.local";
const password = "demo-krab-finance";
const { user } = await auth.api.signUpEmail({ body: { email, password, name: "Krab" } });
const api = appRouter.createCaller({
  db,
  session: { user },
  rateLimiter: createRateLimiter(rateLimitConfigFor("development")),
  clientIp: null,
} as unknown as Context);
const cats = await api.category.list();
const cat = (n: string) => cats.find((c) => c.name === n)!.id;

const today = new Date();
const thisMonth = monthKeyOf(today.toISOString().slice(0, 10));
const start = addMonths(thisMonth, -5);
const day = (m: string, d: number) => `${m}-${String(d).padStart(2, "0")}`;

const courant = (
  await api.account.create({
    name: "Compte courant",
    type: "checking",
    initialBalance: "850",
    openingDate: day(start, 1),
    color: "#4f46e5",
    isDefault: true,
  })
).id;
const livret = (
  await api.account.create({
    name: "Livret A",
    type: "savings_regulated",
    initialBalance: "2400",
    openingDate: day(start, 1),
    color: "#10b981",
  })
).id;
const vacancesProject = (
  await api.project.create({
    name: "Vacances d'été",
    startDate: day(start, 1),
    status: "active",
    expenses: [
      { name: "Transport", amount: "300" },
      { name: "Hébergement", amount: "600" },
      { name: "Sur place", amount: "300" },
    ],
  })
).id;

for (let i = 0; i < 6; i++) {
  const m = addMonths(start, i);
  const isCurrent = m === thisMonth;
  const lastDay = isCurrent ? Math.min(today.getDate(), 28) : 28;
  const tx = async (
    d: number,
    type: "expense" | "income",
    amount: string,
    label: string,
    category: string,
    extra = {},
  ) => {
    if (d <= lastDay)
      await api.transaction.create({
        type,
        accountId: courant,
        amount,
        date: day(m, d),
        label,
        categoryId: cat(category),
        ...extra,
      });
  };
  await tx(1, "income", "1250", "Salaire", "Salaire");
  await tx(5, "income", "200", "APL", "APL");
  await tx(5, "income", "100", "Prime d'activité", "Prime d'activité");
  await tx(5, "income", "90", "Mobili-Jeune", "Mobili-Jeune");
  await tx(3, "expense", "540", "Loyer", "Loyer");
  await tx(8, "expense", "100", "Électricité", "Électricité");
  await tx(10, "expense", "36", "Internet", "Internet");
  await tx(2, "expense", "25", "Basic-Fit", "Sport");
  await tx(4, "expense", "21,98", "Claude Code", "Logiciels");
  await tx(6, "expense", "122", "Abonnement SNCF", "Abonnement SNCF");
  await tx(7, "expense", `${60 + i * 7},40`, "Courses Carrefour", "Courses");
  await tx(14, "expense", `${55 + i * 3},15`, "Marché", "Courses");
  await tx(21, "expense", "68,30", "Courses Lidl", "Courses");
  await tx(12, "expense", `${35 + i * 5},00`, "Restaurant", "Sorties & restaurants");
  await tx(19, "expense", "24,50", "Cinéma", "Sorties & restaurants");
  if (i % 2) await tx(16, "expense", "45", "Cadeau anniversaire", "Cadeaux");
  if (i >= 3)
    await tx(18, "expense", `${120 + i * 40}`, "Réservation vacances", "Vacances", {
      projectId: vacancesProject,
    });
  if (2 <= lastDay)
    await api.transaction.transfer({
      fromAccountId: courant,
      toAccountId: livret,
      amount: "100",
      date: day(m, 2),
      label: "Épargne mensuelle",
    });

  const lines: [string, string, string][] = [
    ["Salaire", "Salaire", "1250"],
    ["Aides", "Aides", "390"],
    ["Logement", "Logement", "676"],
    ["Transport", "Transport", "122"],
    ["Abonnements", "Abonnements", "46,98"],
    ["Courses", "Courses", "260"],
    ["Sorties", "Sorties & restaurants", "200"],
    ["Vacances", "Vacances", "100"],
    ["Cadeaux", "Cadeaux", "100"],
    ["Épargne", "Épargne", "100"],
  ];
  for (const [name, category, planned] of lines) {
    await api.budget.upsertLine({
      month: m,
      name,
      categoryId: cat(category),
      planned,
      rollover: name === "Courses" ? "carry_remaining" : "none",
    });
  }
}

console.log(`Données de démonstration créées. Connexion : ${email} / ${password}`);
await client.end();
