import type { DimensionValue } from "react-native";
import { StyleSheet, View } from "react-native";
import { radius, useTheme } from "@/theme";

interface Props {
  /** Avancement en points de base (10 000 = 100 %), plafonné à 100 % pour l'affichage. */
  basisPoints: bigint;
  color: string;
}

/** Barre de progression purement visuelle : le libellé accessible est porté par la ligne parente. */
export function ProgressBar({ basisPoints, color }: Props) {
  const c = useTheme();
  const bp = basisPoints < 0n ? 0n : basisPoints > 10_000n ? 10_000n : basisPoints;
  // Largeur exacte en pourcentage, calculée en entiers (« 42.15% »).
  const width = `${bp / 100n}.${(bp % 100n).toString().padStart(2, "0")}%` as DimensionValue;
  return (
    <View
      style={[styles.track, { backgroundColor: c.surfaceMuted }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <View style={[styles.fill, { width, backgroundColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: radius.sm, overflow: "hidden" },
  fill: { height: "100%", borderRadius: radius.sm },
});
