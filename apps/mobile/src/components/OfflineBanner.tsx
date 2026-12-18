import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useIsOnline } from "@/sync";
import { fontSize, spacing, useTheme } from "@/theme";

/** Bandeau discret affiché tant que l'appareil est hors ligne (les données affichées peuvent dater). */
export function OfflineBanner() {
  const c = useTheme();
  const online = useIsOnline();
  const insets = useSafeAreaInsets();
  if (online) return null;
  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: c.surfaceMuted, borderColor: c.border, paddingTop: insets.top + 4 },
      ]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="bandeau-hors-ligne"
    >
      <Text style={[styles.text, { color: c.text }]}>
        Hors ligne : les données affichées peuvent ne pas être à jour.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: spacing[4],
    paddingBottom: spacing[1] + 2,
    borderBottomWidth: 1,
  },
  text: { fontSize: fontSize.xs, textAlign: "center", fontWeight: "500" },
});
