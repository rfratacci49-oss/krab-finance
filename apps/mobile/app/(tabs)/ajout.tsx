import { StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTheme } from "@/theme";

export default function Screen() {
  const c = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <Text style={[styles.title, { color: c.text }]}>Ajout rapide</Text>
      <Text style={{ color: c.textMuted }}>
        Saisie d'une dépense en 3 gestes : arrive en phase 4.
      </Text>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 8 },
  title: { fontSize: 24, fontWeight: "700" },
});
