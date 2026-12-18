import { describe, expect, it } from "vitest";
import { categoryPath, categoryTree } from "./categories";
import type { Category } from "./types";

type CategoryFixture = Pick<Category, "id" | "name" | "kind" | "parentId">;
const cat = (id: string, kind: "expense" | "income", parentId: string | null = null): Category =>
  ({ id, name: id, kind, parentId }) satisfies CategoryFixture as unknown as Category;

const courses = cat("Courses", "expense");
const restaurant = cat("Restaurant", "expense");
const essence = cat("Essence", "expense");
const loisirs = cat("Loisirs", "expense");
const cinema = cat("Cinéma", "expense", "Loisirs");
const salaire = cat("Salaire", "income");
const primes = cat("Primes", "income", "Salaire");
const categories = [courses, restaurant, essence, loisirs, cinema, salaire, primes];

const ids = (list: readonly Category[]) => list.map((c) => c.id);

describe("categoryTree", () => {
  it("regroupe les sous-catégories sous leur parent, dans l'ordre fourni", () => {
    expect(categoryTree(categories, "expense").map((n) => [n.parent.id, ids(n.children)])).toEqual([
      ["Courses", []],
      ["Restaurant", []],
      ["Essence", []],
      ["Loisirs", ["Cinéma"]],
    ]);
    expect(categoryTree(categories, "income").map((n) => [n.parent.id, ids(n.children)])).toEqual([
      ["Salaire", ["Primes"]],
    ]);
  });

  it("chaque catégorie de la nature apparaît une seule fois quand les parents existent", () => {
    const tree = categoryTree(categories, "expense");
    const all = tree.flatMap((n) => [n.parent.id, ...ids(n.children)]);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(ids(categories.filter((c) => c.kind === "expense")).sort());
  });

  it("une sous-catégorie dont le parent est absent n'apparaît pas", () => {
    const orphan = cat("Orpheline", "expense", "Inconnu");
    const tree = categoryTree([courses, orphan], "expense");
    expect(tree.map((n) => n.parent.id)).toEqual(["Courses"]);
    expect(tree[0]!.children).toEqual([]);
  });
});

describe("categoryPath", () => {
  it("nom seul pour une catégorie principale", () => {
    expect(categoryPath(loisirs, categories)).toBe("Loisirs");
  });
  it("« Parent › Enfant » pour une sous-catégorie", () => {
    expect(categoryPath(cinema, categories)).toBe("Loisirs › Cinéma");
  });
  it("nom seul si le parent est introuvable", () => {
    expect(categoryPath(cinema, [cinema])).toBe("Cinéma");
  });
});
