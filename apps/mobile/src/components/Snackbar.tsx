import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from "react-native";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";

export interface SnackbarMessage {
  message: string;
  tone?: "success" | "error" | "info";
  action?: { label: string; onPress: () => void };
  /** Durée d'affichage en ms (10 s par défaut quand une action « Annuler » est proposée). */
  duration?: number;
}

/** Message temporaire avec action facultative ; annoncé aux lecteurs d'écran. */
export function useSnackbar() {
  const [current, setCurrent] = useState<(SnackbarMessage & { key: number }) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setCurrent(null);
  }, []);

  const show = useCallback((msg: SnackbarMessage) => {
    if (timer.current) clearTimeout(timer.current);
    setCurrent({ ...msg, key: Date.now() });
    AccessibilityInfo.announceForAccessibility(msg.message);
    timer.current = setTimeout(
      () => setCurrent(null),
      msg.duration ?? (msg.action ? 10_000 : 4_000),
    );
  }, []);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  return { current, show, hide };
}

export function Snackbar({
  current,
  onHide,
}: {
  current: SnackbarMessage | null;
  onHide: () => void;
}) {
  const c = useTheme();
  if (!current) return null;
  const accent =
    current.tone === "error" ? c.danger : current.tone === "success" ? c.income : c.primary;
  return (
    <View
      style={[styles.bar, { backgroundColor: c.text, borderLeftColor: accent }]}
      accessibilityLiveRegion="polite"
      accessibilityRole={current.tone === "error" ? "alert" : "text"}
      testID="snackbar"
    >
      <Text style={[styles.message, { color: c.background }]}>{current.message}</Text>
      {current.action ? (
        <Pressable
          onPress={() => {
            current.action!.onPress();
            onHide();
          }}
          accessibilityRole="button"
          accessibilityLabel={current.action.label}
          testID="snackbar-action"
          style={styles.action}
        >
          <Text style={[styles.actionText, { color: c.background }]}>{current.action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: spacing[4],
    right: spacing[4],
    bottom: spacing[4],
    borderRadius: radius.md,
    borderLeftWidth: 4,
    paddingLeft: spacing[4],
    paddingRight: spacing[2],
    minHeight: minTouchTarget + 8,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[2],
  },
  message: { flex: 1, fontSize: fontSize.sm, paddingVertical: spacing[3] },
  action: {
    minHeight: minTouchTarget,
    minWidth: minTouchTarget,
    paddingHorizontal: spacing[3],
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { fontSize: fontSize.sm, fontWeight: "700", textDecorationLine: "underline" },
});
