import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { errorMessage } from "@/errors";
import { fontSize, spacing, useTheme } from "@/theme";
import { Button } from "./Button";

/** États communs des écrans : chargement, erreur (avec « Réessayer »), vide. */
export function LoadingState({ label = "Chargement…" }: { label?: string }) {
  const c = useTheme();
  return (
    <View
      style={styles.box}
      accessible
      accessibilityLabel={label}
      accessibilityRole="progressbar"
      testID="chargement"
    >
      <ActivityIndicator color={c.primary} size="large" />
      <Text style={[styles.text, { color: c.textMuted }]}>{label}</Text>
    </View>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const c = useTheme();
  return (
    <View style={styles.box} testID="erreur">
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="alert">
        Impossible de charger les données
      </Text>
      <Text style={[styles.text, { color: c.textMuted }]}>{errorMessage(error)}</Text>
      <Button label="Réessayer" variant="secondary" onPress={onRetry} testID="reessayer" />
    </View>
  );
}

export function EmptyState({ title, message }: { title: string; message?: string }) {
  const c = useTheme();
  return (
    <View style={styles.box} testID="vide">
      <Text style={[styles.title, { color: c.text }]}>{title}</Text>
      {message ? <Text style={[styles.text, { color: c.textMuted }]}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing[3],
    paddingVertical: spacing[10],
    paddingHorizontal: spacing[6],
  },
  title: { fontSize: fontSize.lg, fontWeight: "600", textAlign: "center" },
  text: { fontSize: fontSize.sm, textAlign: "center" },
});
