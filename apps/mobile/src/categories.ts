import type { Category, TransactionItem } from "./types";

/**
 * Classement des catégories pour l'ajout rapide : les plus utilisées dans les transactions
 * récentes d'abord (à égalité, la plus récemment utilisée).
 */
export function rankRecentCategories(
  categories: readonly Category[],
  recent: readonly TransactionItem[],
  kind: "expense" | "income",
  limit = 6,
): Category[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const stats = new Map<string, { count: number; lastIndex: number }>();
  recent.forEach((tx, index) => {
    for (const split of tx.splits) {
      if (!split.categoryId) continue;
      const cat = byId.get(split.categoryId);
      if (!cat || cat.kind !== kind) continue;
      const s = stats.get(cat.id);
      if (s) s.count += 1;
      else stats.set(cat.id, { count: 1, lastIndex: index });
    }
  });
  return [...stats.entries()]
    .sort(([, a], [, b]) => b.count - a.count || a.lastIndex - b.lastIndex)
    .slice(0, limit)
    .map(([id]) => byId.get(id)!);
}

export interface CategoryTree {
  parent: Category;
  children: Category[];
}

/** Catégories principales (avec leurs sous-catégories) d'une nature donnée, dans l'ordre défini par l'utilisateur. */
export function categoryTree(categories: readonly Category[], kind: "expense" | "income") {
  const ofKind = categories.filter((c) => c.kind === kind);
  const mains = ofKind.filter((c) => !c.parentId);
  return mains.map<CategoryTree>((parent) => ({
    parent,
    children: ofKind.filter((c) => c.parentId === parent.id),
  }));
}

/** « Alimentation › Courses » pour une sous-catégorie, sinon le nom seul. */
export function categoryPath(category: Category, categories: readonly Category[]) {
  if (!category.parentId) return category.name;
  const parent = categories.find((c) => c.id === category.parentId);
  return parent ? `${parent.name} › ${category.name}` : category.name;
}
