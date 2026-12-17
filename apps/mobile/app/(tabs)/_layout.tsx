import { Redirect, Tabs } from "expo-router";
import { ActivityIndicator, View } from "react-native";
import { authClient } from "@/auth-client";
import { useTheme } from "@/theme";

export default function TabsLayout() {
  const c = useTheme();
  const { data: session, isPending } = authClient.useSession();
  if (isPending) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: c.background,
        }}
      >
        <ActivityIndicator />
      </View>
    );
  }
  if (!session) return <Redirect href="/connexion" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.primary,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Soldes" }} />
      <Tabs.Screen name="ajout" options={{ title: "Ajouter" }} />
      <Tabs.Screen name="budgets" options={{ title: "Budgets" }} />
    </Tabs>
  );
}
