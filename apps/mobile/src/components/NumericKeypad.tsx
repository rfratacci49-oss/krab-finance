import * as Haptics from "expo-haptics";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import type { KeypadKey } from "@/amount";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";

const ROWS: KeypadKey[][] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  [",", "0", "⌫"],
];

const TEST_IDS: Partial<Record<KeypadKey, string>> = { ",": "pave-virgule", "⌫": "pave-effacer" };
const LABELS: Partial<Record<KeypadKey, string>> = {
  ",": "Virgule",
  "⌫": "Effacer le dernier chiffre. Appui long : tout effacer",
};

interface Props {
  onKey: (key: KeypadKey) => void;
  onClear: () => void;
}

/** Pavé numérique intégré (pas de clavier système) : saisie d'un montant en un seul geste continu. */
export function NumericKeypad({ onKey, onClear }: Props) {
  const c = useTheme();
  return (
    <View style={styles.pad} accessibilityLabel="Pavé numérique" testID="pave">
      {ROWS.map((row) => (
        <View key={row.join("")} style={styles.row}>
          {row.map((key) => (
            <Pressable
              key={key}
              testID={TEST_IDS[key] ?? `pave-${key}`}
              accessibilityRole="keyboardkey"
              accessibilityLabel={LABELS[key] ?? key}
              onPress={() => {
                if (Platform.OS !== "web") void Haptics.selectionAsync();
                onKey(key);
              }}
              onLongPress={key === "⌫" ? onClear : undefined}
              style={({ pressed }) => [
                styles.key,
                { backgroundColor: pressed ? c.surfaceMuted : c.surface, borderColor: c.border },
              ]}
            >
              <Text style={[styles.keyText, { color: c.text }]}>{key}</Text>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { gap: spacing[1] + 2 },
  row: { flexDirection: "row", gap: spacing[1] + 2 },
  key: {
    flex: 1,
    minHeight: minTouchTarget + 2,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  keyText: { fontSize: fontSize.xl, fontWeight: "600" },
});
