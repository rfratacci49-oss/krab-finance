import { Fragment, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type CategoryTree, categoryPath } from "@/categories";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";
import type { Category } from "@/types";

interface Props {
  recent: Category[];
  tree: CategoryTree[];
  all: readonly Category[];
  selectedId: string | null;
  /** `source` : tuile « Récentes » ou grille complète (l'ajout rapide n'enregistre que les récentes). */
  onSelect: (category: Category, source: "recent" | "grid") => void;
  /** Préfixe des testID (plusieurs grilles peuvent coexister, ex. « fiche- »). */
  idPrefix?: string;
}

const PER_ROW = 3;

function rows<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += PER_ROW) out.push(items.slice(i, i + PER_ROW));
  return out;
}

/**
 * Choix de catégorie en un toucher : les plus utilisées récemment d'abord, puis toutes les
 * catégories principales. Toucher une catégorie qui a des sous-catégories la choisit
 * ET affiche ses sous-catégories juste sous sa ligne, pour préciser si besoin.
 */
export function CategoryGrid({ recent, tree, all, selectedId, onSelect, idPrefix = "" }: Props) {
  const c = useTheme();
  // Une sous-catégorie déjà choisie (modification) : son parent est déplié d'emblée.
  const [expandedId, setExpandedId] = useState<string | null>(
    () => all.find((x) => x.id === selectedId)?.parentId ?? null,
  );
  const expanded = tree.find((t) => t.parent.id === expandedId);

  return (
    <View style={styles.box} accessibilityRole="radiogroup" accessibilityLabel="Catégorie">
      {recent.length ? (
        <>
          <Text style={[styles.heading, { color: c.textMuted }]} accessibilityRole="header">
            Récentes
          </Text>
          <View style={styles.grid}>
            {recent.map((cat) => (
              <Tile
                key={cat.id}
                label={cat.name}
                hint={cat.parentId ? categoryPath(cat, all).split(" › ")[0] : undefined}
                color={cat.color}
                selected={selectedId === cat.id}
                testID={`${idPrefix}recente-${cat.name}`}
                accessibilityLabel={categoryPath(cat, all)}
                onPress={() => onSelect(cat, "recent")}
              />
            ))}
          </View>
        </>
      ) : null}
      <Text style={[styles.heading, { color: c.textMuted }]} accessibilityRole="header">
        Toutes les catégories
      </Text>
      {rows(tree).map((row) => (
        <Fragment key={row[0]!.parent.id}>
          <View style={styles.grid}>
            {row.map(({ parent, children }) => (
              <Tile
                key={parent.id}
                label={parent.name}
                color={parent.color}
                selected={selectedId === parent.id}
                expandable={children.length > 0}
                expanded={expandedId === parent.id}
                testID={`${idPrefix}categorie-${parent.name}`}
                accessibilityLabel={
                  children.length
                    ? `${parent.name}, ${children.length} sous-catégories`
                    : parent.name
                }
                onPress={() => {
                  onSelect(parent, "grid");
                  setExpandedId(children.length && expandedId !== parent.id ? parent.id : null);
                }}
              />
            ))}
          </View>
          {expanded && row.some((t) => t.parent.id === expanded.parent.id) ? (
            <View
              style={[styles.sub, { borderColor: c.border, backgroundColor: c.surfaceMuted }]}
              testID={`${idPrefix}sous-categories-${expanded.parent.name}`}
            >
              <Text style={[styles.heading, { color: c.textMuted }]} accessibilityRole="header">
                Préciser {expanded.parent.name}
              </Text>
              <View style={styles.grid}>
                {expanded.children.map((child) => (
                  <Tile
                    key={child.id}
                    label={child.name}
                    color={child.color ?? expanded.parent.color}
                    selected={selectedId === child.id}
                    testID={`${idPrefix}categorie-${child.name}`}
                    accessibilityLabel={`${expanded.parent.name} › ${child.name}`}
                    onPress={() => onSelect(child, "grid")}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </Fragment>
      ))}
    </View>
  );
}

/**
 * Un mot long (« Abonnements ») ne tient pas sur la largeur d'une tuile : il serait coupé en
 * plein mot. adjustsFontSizeToFit n'agit que sur iOS ; on réduit donc aussi la taille d'emblée
 * (même facteur minimal 0,85) pour Android et l'aperçu web.
 */
const LONG_WORD = 11;
const longWord = (label: string) => label.split(/\s+/).some((w) => w.length >= LONG_WORD);

function Tile({
  label,
  hint,
  color,
  selected,
  expandable,
  expanded,
  testID,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  hint?: string | undefined;
  color: string | null;
  selected: boolean;
  expandable?: boolean;
  expanded?: boolean;
  testID: string;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{
        selected,
        checked: selected,
        expanded: expandable ? !!expanded : undefined,
      }}
      style={({ pressed }) => [
        styles.tile,
        {
          backgroundColor: selected ? c.primary : c.surface,
          borderColor: selected ? c.primary : c.border,
          borderLeftColor: color ?? c.textMuted,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <View style={styles.tileText}>
        <Text
          style={[
            styles.tileLabel,
            longWord(label) ? styles.tileLabelLong : null,
            { color: selected ? c.primaryText : c.text },
          ]}
          numberOfLines={2}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
          textBreakStrategy="simple"
        >
          {label}
        </Text>
        {hint ? (
          <Text
            style={[styles.tileHint, { color: selected ? c.primaryText : c.textMuted }]}
            numberOfLines={1}
          >
            {hint}
          </Text>
        ) : null}
      </View>
      {expandable ? (
        <Text style={[styles.chevron, { color: selected ? c.primaryText : c.textMuted }]}>
          {expanded ? "▾" : "›"}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing[2] },
  heading: { fontSize: fontSize.xs, fontWeight: "600", textTransform: "uppercase" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing[2] },
  sub: { borderWidth: 1, borderRadius: radius.lg, padding: spacing[3], gap: spacing[2] },
  tile: {
    flexBasis: "31%",
    flexGrow: 0,
    minHeight: minTouchTarget + 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    paddingLeft: spacing[2],
    paddingRight: spacing[1],
    paddingVertical: spacing[1] + 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  tileText: { flex: 1, minWidth: 0 },
  chevron: { fontSize: fontSize.sm },
  tileLabel: { fontSize: fontSize.sm, fontWeight: "500" },
  tileLabelLong: { fontSize: Math.round(fontSize.sm * 0.85) },
  tileHint: { fontSize: fontSize.xs },
});
