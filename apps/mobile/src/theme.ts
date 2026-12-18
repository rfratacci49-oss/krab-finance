import { fontSize, minTouchTarget, palette, radius, spacing } from "@krab/design-tokens";
import { useColorScheme } from "react-native";

export type Palette = (typeof palette)["light"] | (typeof palette)["dark"];

/** Couleurs sémantiques du thème courant (clair / sombre selon le réglage du système). */
export function useTheme(): Palette {
  return palette[useColorScheme() === "dark" ? "dark" : "light"];
}

export function useIsDark() {
  return useColorScheme() === "dark";
}

export { fontSize, minTouchTarget, radius, spacing };
