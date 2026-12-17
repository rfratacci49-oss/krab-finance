import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authClient } from "@/auth-client";
import { Button } from "@/components/Button";
import { fontSize, minTouchTarget, radius, spacing, useTheme } from "@/theme";

export default function SignIn() {
  const c = useTheme();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    if (!email.trim() || !password) return setError("Saisis ton email et ton mot de passe.");
    setLoading(true);
    setError(null);
    try {
      const res = await authClient.signIn.email({ email: email.trim(), password });
      if (res.error) {
        setError(
          res.error.status === 429
            ? "Trop de tentatives. Patiente quelques minutes."
            : "Email ou mot de passe incorrect.",
        );
        return;
      }
      queryClient.clear();
      router.replace("/");
    } catch {
      setError("Impossible de joindre le serveur. Vérifie ta connexion.");
    } finally {
      setLoading(false);
    }
  }

  const input = [
    styles.input,
    { borderColor: c.border, color: c.text, backgroundColor: c.surface },
  ];
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.inner}
      >
        <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
          Krab Finance
        </Text>
        <Text style={[styles.subtitle, { color: c.textMuted }]}>
          Connecte-toi pour suivre ton budget.
        </Text>
        <View style={styles.form}>
          <TextInput
            style={input}
            placeholder="Email"
            placeholderTextColor={c.textMuted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            value={email}
            onChangeText={setEmail}
            accessibilityLabel="Email"
            testID="champ-email"
          />
          <TextInput
            style={input}
            placeholder="Mot de passe"
            placeholderTextColor={c.textMuted}
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            value={password}
            onChangeText={setPassword}
            onSubmitEditing={() => void submit()}
            accessibilityLabel="Mot de passe"
            testID="champ-mot-de-passe"
          />
          {error ? (
            <Text style={{ color: c.danger }} accessibilityRole="alert" testID="erreur-connexion">
              {error}
            </Text>
          ) : null}
          <Button
            label="Se connecter"
            onPress={() => void submit()}
            loading={loading}
            testID="se-connecter"
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  inner: { flex: 1, padding: spacing[6], justifyContent: "center" },
  title: { fontSize: fontSize["2xl"], fontWeight: "700", textAlign: "center" },
  subtitle: {
    fontSize: fontSize.base,
    textAlign: "center",
    marginTop: spacing[2],
    marginBottom: spacing[8],
  },
  form: { gap: spacing[3] },
  input: {
    minHeight: minTouchTarget + 4,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing[4],
    fontSize: fontSize.base,
  },
});
