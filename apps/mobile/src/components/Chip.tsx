import { Pressable, StyleSheet, Text } from "react-native";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";

interface Props {
  label: string;
  selected?: boolean;
  onPress: () => void;
  testID?: string;
  accessibilityLabel?: string;
  color?: string | null;
}

/** Choix exclusif (compte, date, type…) : état « sélectionné » annoncé aux lecteurs d'écran. */
export function Chip({
  label,
  selected = false,
  onPress,
  testID,
  accessibilityLabel,
  color,
}: Props) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected, checked: selected }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? c.primary : c.surface,
          borderColor: selected ? c.primary : (color ?? c.border),
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      <Text style={[styles.label, { color: selected ? c.primaryText : c.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    minHeight: minTouchTarget,
    paddingHorizontal: spacing[4],
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontSize: fontSize.sm, fontWeight: "500" },
});
