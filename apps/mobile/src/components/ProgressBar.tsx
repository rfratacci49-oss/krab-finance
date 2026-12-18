import type { DimensionValue } from "react-native";
import { StyleSheet, View } from "react-native";
import { radius, useIsDark, useTheme } from "@/theme";

interface Props {
  /** Avancement en points de base (10 000 = 100 %), plafonné à 100 % pour l'affichage. */
  basisPoints: bigint;
  color: string;
}

/** Barre de progression purement visuelle : le libellé accessible est porté par la ligne parente. */
export function ProgressBar({ basisPoints, color }: Props) {
  const c = useTheme();
  // En sombre, surfaceMuted se confond avec la carte : la piste prend la couleur de bordure.
  const track = useIsDark() ? c.border : c.surfaceMuted;
  const bp = basisPoints < 0n ? 0n : basisPoints > 10_000n ? 10_000n : basisPoints;
  // Largeur exacte en pourcentage, calculée en entiers (« 42.15% »).
  const width = `${bp / 100n}.${(bp % 100n).toString().padStart(2, "0")}%` as DimensionValue;
  return (
    <View
      style={[styles.track, { backgroundColor: track }]}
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
