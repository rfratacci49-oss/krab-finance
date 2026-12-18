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

/** Bouton central « Ajouter » : pastille ronde 44×44 sans libellé visible (libellé accessible porté par l'onglet). */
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
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  plus: { fontSize: 28, lineHeight: 32, fontWeight: "700" },
});
