import type { Category } from "./types";

/**
 * Options de sélection hiérarchiques : chaque catégorie principale suivie de ses sous-catégories
 * (indentées). Les catégories système (transferts, ajustements) sont exclues.
 */
export function categoryOptions(
  categories: readonly Category[],
  kind?: "expense" | "income",
): { value: string; label: string }[] {
  const usable = categories.filter((c) => !c.isSystem && (!kind || c.kind === kind));
  const roots = usable.filter((c) => !c.parentId || !usable.some((p) => p.id === c.parentId));
  return roots.flatMap((root) => [
    { value: root.id, label: root.name },
    ...usable
      .filter((c) => c.parentId === root.id)
      .map((c) => ({ value: c.id, label: `\u00a0\u00a0\u00a0↳ ${c.name}` })),
  ]);
}

/** Nom affiché d'une catégorie (« Logement › Loyer »). */
export function categoryLabel(categories: readonly Category[], id: string | null | undefined) {
  if (!id) return null;
  const c = categories.find((x) => x.id === id);
  if (!c) return null;
  const parent = c.parentId ? categories.find((x) => x.id === c.parentId) : null;
  return parent ? `${parent.name} › ${c.name}` : c.name;
}

/** Couleur d'une catégorie (celle du parent à défaut). */
export function categoryColor(categories: readonly Category[], id: string | null | undefined) {
  const c = id ? categories.find((x) => x.id === id) : null;
  if (!c) return null;
  if (c.color) return c.color;
  return categories.find((x) => x.id === c.parentId)?.color ?? null;
}
