import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { fontSize, spacing, useTheme } from "@/theme";

/** Titre d'écran (annoncé comme en-tête) avec une zone d'action facultative à droite. */
export function ScreenHeader({ title, right }: { title: string; right?: ReactNode }) {
  const c = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing[5],
    paddingTop: spacing[4],
    paddingBottom: spacing[2],
  },
  title: { fontSize: fontSize["2xl"], fontWeight: "700" },
});
