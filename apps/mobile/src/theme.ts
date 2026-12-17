import { palette } from "@krab/design-tokens";
import { useColorScheme } from "react-native";

export function useTheme() {
  return palette[useColorScheme() === "dark" ? "dark" : "light"];
}
