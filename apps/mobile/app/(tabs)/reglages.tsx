import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Platform, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authClient } from "@/auth-client";
import { useBiometric } from "@/biometric";
import { Button } from "@/components/Button";
import { ScreenHeader } from "@/components/ScreenHeader";
import { signOutAndCleanUp } from "@/session";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";

/** Réglages : verrouillage biométrique (US-8.1) et déconnexion. */
export default function Settings() {
  const c = useTheme();
  const queryClient = useQueryClient();
  const { data: session } = authClient.useSession();
  const biometric = useBiometric();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);

  async function toggle(value: boolean) {
    setBusy(true);
    setMessage(null);
    const result = await biometric.setEnabled(value);
    setBusy(false);
    if (value && !result) setMessage("Authentification annulée : le verrouillage reste désactivé.");
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await signOutAndCleanUp({
        queryClient,
        disableBiometric: () => biometric.setEnabled(false),
      });
    } finally {
      setSigningOut(false);
      setConfirmingSignOut(false);
    }
  }

  const card = [styles.card, { backgroundColor: c.surface, borderColor: c.border }];
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]} edges={["top"]}>
      <ScreenHeader title="Réglages" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={card}>
          <Text style={[styles.cardTitle, { color: c.textMuted }]}>Compte</Text>
          <Text style={[styles.text, { color: c.text }]} testID="email-utilisateur">
            {session?.user.email ?? "—"}
          </Text>
        </View>

        <View style={card}>
          <Text style={[styles.cardTitle, { color: c.textMuted }]}>Sécurité</Text>
          {Platform.OS === "web" ? (
            <Text style={[styles.text, { color: c.textMuted }]}>
              Le verrouillage biométrique est disponible dans l&apos;application iOS et Android.
            </Text>
          ) : biometric.supported ? (
            <>
              <View style={styles.switchRow}>
                <Text style={[styles.text, styles.flex, { color: c.text }]}>
                  Verrouiller avec la biométrie
                </Text>
                <Switch
                  value={biometric.enabled}
                  onValueChange={(v) => void toggle(v)}
                  disabled={busy}
                  accessibilityLabel="Verrouiller avec la biométrie"
                  accessibilityHint="Demande Face ID, l'empreinte ou le code de l'appareil à l'ouverture et après 5 minutes en arrière-plan"
                  testID="interrupteur-biometrie"
                  trackColor={{ true: c.primary, false: c.border }}
                />
              </View>
              <Text style={[styles.hint, { color: c.textMuted }]}>
                À l&apos;ouverture et au retour après plus de 5 minutes. Le code de l&apos;appareil
                reste possible en secours.
              </Text>
            </>
          ) : (
            <Text style={[styles.text, { color: c.textMuted }]}>
              Aucune biométrie n&apos;est configurée sur cet appareil : active Face ID ou
              l&apos;empreinte dans les réglages du téléphone pour verrouiller Krab Finance.
            </Text>
          )}
          {message ? (
            <Text style={[styles.hint, { color: c.warning }]} accessibilityRole="alert">
              {message}
            </Text>
          ) : null}
        </View>

        {confirmingSignOut ? (
          <View
            style={[card, { borderColor: c.danger }]}
            accessibilityRole="alert"
            testID="confirmation-deconnexion"
          >
            <Text style={[styles.confirmTitle, { color: c.text }]}>Te déconnecter ?</Text>
            <Text style={[styles.hint, { color: c.textMuted }]}>
              Le verrouillage biométrique sera désactivé.
            </Text>
            <View style={styles.confirmButtons}>
              <Button
                label="Rester connecté"
                variant="secondary"
                onPress={() => setConfirmingSignOut(false)}
                style={styles.flex}
                testID="annuler-deconnexion"
              />
              <Button
                label="Me déconnecter"
                variant="danger"
                onPress={() => void signOut()}
                loading={signingOut}
                style={styles.flex}
                testID="confirmer-deconnexion"
              />
            </View>
          </View>
        ) : (
          <Button
            label="Se déconnecter"
            variant="secondary"
            onPress={() => setConfirmingSignOut(true)}
            accessibilityHint="Demande une confirmation"
            testID="deconnexion"
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  flex: { flex: 1 },
  content: { padding: spacing[5], gap: spacing[4] },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing[4], gap: spacing[2] },
  cardTitle: { fontSize: fontSize.xs, fontWeight: "600", textTransform: "uppercase" },
  text: { fontSize: fontSize.base },
  hint: { fontSize: fontSize.sm },
  confirmTitle: { fontSize: fontSize.base, fontWeight: "700" },
  confirmButtons: { flexDirection: "row", gap: spacing[2], marginTop: spacing[2] },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing[3],
    minHeight: minTouchTarget,
  },
});
