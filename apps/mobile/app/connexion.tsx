import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { authClient } from "@/auth-client";
import { useTheme } from "@/theme";

export default function SignIn() {
  const c = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit() {
    setLoading(true);
    setError(null);
    const res = await authClient.signIn.email({ email, password });
    setLoading(false);
    if (res.error) return setError("Email ou mot de passe incorrect.");
    router.replace("/");
  }

  const input = [
    styles.input,
    { borderColor: c.border, color: c.text, backgroundColor: c.surface },
  ];
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <Text style={[styles.title, { color: c.text }]}>🦀 Krab Finance</Text>
      <View style={styles.form}>
        <TextInput
          style={input}
          placeholder="Email"
          placeholderTextColor={c.textMuted}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          accessibilityLabel="Email"
        />
        <TextInput
          style={input}
          placeholder="Mot de passe"
          placeholderTextColor={c.textMuted}
          secureTextEntry
          autoComplete="current-password"
          value={password}
          onChangeText={setPassword}
          accessibilityLabel="Mot de passe"
        />
        {error ? (
          <Text style={{ color: c.danger }} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <Pressable
          style={[styles.button, { backgroundColor: c.primary }]}
          onPress={submit}
          disabled={loading}
          accessibilityRole="button"
        >
          {loading ? (
            <ActivityIndicator color={c.primaryText} />
          ) : (
            <Text style={[styles.buttonText, { color: c.primaryText }]}>Se connecter</Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "700", textAlign: "center", marginBottom: 32 },
  form: { gap: 12 },
  input: { height: 48, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 16 },
  button: {
    height: 48,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  buttonText: { fontSize: 16, fontWeight: "600" },
});
