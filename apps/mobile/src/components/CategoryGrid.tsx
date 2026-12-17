import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type CategoryTree, categoryPath } from "@/categories";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";
import type { Category } from "@/types";

interface Props {
  recent: Category[];
  tree: CategoryTree[];
  all: readonly Category[];
  selectedId: string | null;
  onSelect: (category: Category) => void;
}

/**
 * Choix de catégorie en un toucher : les plus utilisées récemment d'abord, puis toutes les
 * catégories principales. Toucher une catégorie qui a des sous-catégories la choisit
 * ET affiche ses sous-catégories pour préciser si besoin.
 */
export function CategoryGrid({ recent, tree, all, selectedId, onSelect }: Props) {
  const c = useTheme();
  const [expandedId, setExpandedId] = useState<string | null>(null);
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
                testID={`recente-${cat.name}`}
                accessibilityLabel={categoryPath(cat, all)}
                onPress={() => onSelect(cat)}
              />
            ))}
          </View>
        </>
      ) : null}
      <Text style={[styles.heading, { color: c.textMuted }]} accessibilityRole="header">
        Toutes les catégories
      </Text>
      <View style={styles.grid}>
        {tree.map(({ parent, children }) => (
          <Tile
            key={parent.id}
            label={parent.name}
            color={parent.color}
            selected={selectedId === parent.id}
            expandable={children.length > 0}
            expanded={expandedId === parent.id}
            testID={`categorie-${parent.name}`}
            accessibilityLabel={
              children.length ? `${parent.name}, ${children.length} sous-catégories` : parent.name
            }
            onPress={() => {
              onSelect(parent);
              setExpandedId(children.length && expandedId !== parent.id ? parent.id : null);
            }}
          />
        ))}
      </View>
      {expanded ? (
        <View
          style={[styles.sub, { borderColor: c.border, backgroundColor: c.surfaceMuted }]}
          testID={`sous-categories-${expanded.parent.name}`}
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
                testID={`categorie-${child.name}`}
                accessibilityLabel={`${expanded.parent.name} › ${child.name}`}
                onPress={() => onSelect(child)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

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
      <Text
        style={[styles.tileLabel, { color: selected ? c.primaryText : c.text }]}
        numberOfLines={2}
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
    paddingRight: spacing[3],
    paddingVertical: spacing[1] + 2,
    justifyContent: "center",
  },
  chevron: { position: "absolute", right: 4, top: 2, fontSize: fontSize.sm },
  tileLabel: { fontSize: fontSize.sm, fontWeight: "500" },
  tileHint: { fontSize: fontSize.xs },
});
