import { type ColorValue, StyleSheet, Text, View } from "react-native";
import { useTheme } from "@/theme";

/** Icône d'onglet en symbole texte (pas de dépendance d'icônes). */
export function TabIcon({ symbol, color }: { symbol: string; color: ColorValue }) {
  return (
    <Text style={[styles.symbol, { color }]} accessibilityElementsHidden>
      {symbol}
    </Text>
  );
}

/** Bouton central « Ajouter » : pastille pleine, bien visible. */
export function AddTabIcon({ focused }: { focused: boolean }) {
  const c = useTheme();
  return (
    <View
      style={[styles.add, { backgroundColor: c.primary, opacity: focused ? 1 : 0.9 }]}
      accessibilityElementsHidden
    >
      <Text style={[styles.plus, { color: c.primaryText }]}>+</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  symbol: { fontSize: 20, lineHeight: 24, fontWeight: "600" },
  add: {
    width: 44,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  plus: { fontSize: 24, lineHeight: 28, fontWeight: "700" },
});
