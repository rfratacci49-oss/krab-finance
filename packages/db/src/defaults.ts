/** Catégories proposées à l'inscription — inspirées du fichier « Maîtrise Budget.xlsx » (docs/analyse-excel.md). */
import type { Database } from "./index";
import { category } from "./schema";

type Kind = "expense" | "income";
type Group = "fixed" | "variable" | "savings" | "income" | "system";

interface DefaultCategory {
  name: string;
  kind: Kind;
  group: Group;
  color: string;
  icon: string;
  isSystem?: boolean;
  children?: string[];
}

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: "Salaire", kind: "income", group: "income", color: "#16a34a", icon: "briefcase" },
  {
    name: "Aides",
    kind: "income",
    group: "income",
    color: "#22c55e",
    icon: "hand-coins",
    children: ["APL", "Prime d'activité", "Mobili-Jeune"],
  },
  {
    name: "Autres revenus",
    kind: "income",
    group: "income",
    color: "#4ade80",
    icon: "plus-circle",
  },
  {
    name: "Logement",
    kind: "expense",
    group: "fixed",
    color: "#6366f1",
    icon: "home",
    children: ["Loyer", "Électricité", "Internet"],
  },
  {
    name: "Transport",
    kind: "expense",
    group: "fixed",
    color: "#0ea5e9",
    icon: "train",
    children: ["Abonnement SNCF", "Carburant"],
  },
  {
    name: "Abonnements",
    kind: "expense",
    group: "fixed",
    color: "#8b5cf6",
    icon: "repeat",
    children: ["Logiciels", "Sport", "Streaming"],
  },
  { name: "Courses", kind: "expense", group: "variable", color: "#f59e0b", icon: "shopping-cart" },
  {
    name: "Sorties & restaurants",
    kind: "expense",
    group: "variable",
    color: "#ec4899",
    icon: "utensils",
  },
  { name: "Loisirs", kind: "expense", group: "variable", color: "#14b8a6", icon: "gamepad-2" },
  { name: "Shopping", kind: "expense", group: "variable", color: "#f43f5e", icon: "shopping-bag" },
  { name: "Santé", kind: "expense", group: "variable", color: "#ef4444", icon: "heart-pulse" },
  { name: "Cadeaux", kind: "expense", group: "variable", color: "#d946ef", icon: "gift" },
  { name: "Vacances", kind: "expense", group: "variable", color: "#06b6d4", icon: "plane" },
  { name: "Divers", kind: "expense", group: "variable", color: "#64748b", icon: "ellipsis" },
  {
    name: "Épargne",
    kind: "expense",
    group: "savings",
    color: "#10b981",
    icon: "piggy-bank",
    isSystem: true,
  },
];

/** Crée les catégories par défaut d'un utilisateur (idempotent si l'utilisateur n'en a aucune). */
export async function createDefaultCategories(db: Database, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    let order = 0;
    for (const c of DEFAULT_CATEGORIES) {
      const [parent] = await tx
        .insert(category)
        .values({
          userId,
          name: c.name,
          kind: c.kind,
          group: c.group,
          color: c.color,
          icon: c.icon,
          isSystem: c.isSystem ?? false,
          sortOrder: order++,
        })
        .returning({ id: category.id });
      for (const [i, child] of (c.children ?? []).entries()) {
        await tx.insert(category).values({
          userId,
          parentId: parent!.id,
          name: child,
          kind: c.kind,
          group: c.group,
          color: c.color,
          sortOrder: i,
        });
      }
    }
  });
}
