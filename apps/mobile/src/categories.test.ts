import { describe, expect, it } from "vitest";
import { categoryPath, categoryTree, rankRecentCategories } from "./categories";
import type { Category, TransactionItem } from "./types";

type CategoryFixture = Pick<Category, "id" | "name" | "kind" | "parentId">;
const cat = (id: string, kind: "expense" | "income", parentId: string | null = null): Category =>
  ({ id, name: id, kind, parentId }) satisfies CategoryFixture as unknown as Category;

/** Transaction réduite à ses ventilations (seules utilisées par le classement). */
const tx = (...categoryIds: (string | null)[]): TransactionItem =>
  ({ splits: categoryIds.map((categoryId) => ({ categoryId })) }) as unknown as TransactionItem;

const courses = cat("Courses", "expense");
const restaurant = cat("Restaurant", "expense");
const essence = cat("Essence", "expense");
const loisirs = cat("Loisirs", "expense");
const cinema = cat("Cinéma", "expense", "Loisirs");
const salaire = cat("Salaire", "income");
const primes = cat("Primes", "income", "Salaire");
const categories = [courses, restaurant, essence, loisirs, cinema, salaire, primes];

const ids = (list: readonly Category[]) => list.map((c) => c.id);

describe("rankRecentCategories", () => {
  it("classe par fréquence d'utilisation", () => {
    const recent = [tx("Essence"), tx("Courses"), tx("Courses"), tx("Restaurant"), tx("Courses")];
    expect(ids(rankRecentCategories(categories, recent, "expense"))).toEqual([
      "Courses",
      "Essence",
      "Restaurant",
    ]);
  });

  it("à égalité, la plus récemment utilisée d'abord (liste la plus récente en tête)", () => {
    const recent = [tx("Restaurant"), tx("Essence"), tx("Essence"), tx("Restaurant")];
    expect(ids(rankRecentCategories(categories, recent, "expense"))).toEqual([
      "Restaurant",
      "Essence",
    ]);
  });

  it("ne garde que la nature demandée", () => {
    const recent = [tx("Salaire"), tx("Courses"), tx("Primes"), tx("Salaire")];
    expect(ids(rankRecentCategories(categories, recent, "income"))).toEqual(["Salaire", "Primes"]);
    expect(ids(rankRecentCategories(categories, recent, "expense"))).toEqual(["Courses"]);
  });

  it("ignore les ventilations sans catégorie et les catégories inconnues (supprimées)", () => {
    const recent = [tx(null), tx("Supprimée"), tx("Essence", null)];
    expect(ids(rankRecentCategories(categories, recent, "expense"))).toEqual(["Essence"]);
  });

  it("compte chaque ventilation d'une transaction ventilée", () => {
    const recent = [tx("Restaurant"), tx("Courses", "Cinéma"), tx("Cinéma")];
    expect(ids(rankRecentCategories(categories, recent, "expense"))).toEqual([
      "Cinéma",
      "Restaurant",
      "Courses",
    ]);
  });

  it("respecte la limite (6 par défaut)", () => {
    const many = Array.from({ length: 10 }, (_, i) => cat(`C${i}`, "expense"));
    const recent = many.map((c) => tx(c.id));
    expect(rankRecentCategories(many, recent, "expense")).toHaveLength(6);
    expect(ids(rankRecentCategories(many, recent, "expense", 2))).toEqual(["C0", "C1"]);
  });

  it("liste vide sans historique", () => {
    expect(rankRecentCategories(categories, [], "expense")).toEqual([]);
  });
});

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
