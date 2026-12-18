import type { Category } from "./types";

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
