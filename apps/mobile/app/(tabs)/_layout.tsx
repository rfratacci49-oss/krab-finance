import { Redirect, Tabs } from "expo-router";
import { authClient } from "@/auth-client";
import { LoadingState } from "@/components/StateViews";
import { AddTabIcon, TabIcon } from "@/components/TabIcon";
import { useRecurringSync } from "@/recurring-sync";
import { useTheme } from "@/theme";
import { View } from "react-native";

export default function TabsLayout() {
  const c = useTheme();
  const { data: session, isPending } = authClient.useSession();
  useRecurringSync(Boolean(session));
  if (isPending) {
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: c.background }}>
        <LoadingState />
      </View>
    );
  }
  if (!session) return <Redirect href="/connexion" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
        sceneStyle: { backgroundColor: c.background },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Soldes",
          tabBarButtonTestID: "onglet-soldes",
          tabBarAccessibilityLabel: "Soldes des comptes",
          tabBarIcon: ({ color }) => <TabIcon symbol="€" color={color} />,
        }}
      />
      <Tabs.Screen
        name="transactions"
        options={{
          title: "Transactions",
          tabBarButtonTestID: "onglet-transactions",
          tabBarAccessibilityLabel: "Dernières transactions",
          tabBarIcon: ({ color }) => <TabIcon symbol="≡" color={color} />,
        }}
      />
      <Tabs.Screen
        name="ajout"
        options={{
          title: "Ajouter",
          tabBarButtonTestID: "onglet-ajouter",
          tabBarAccessibilityLabel: "Ajouter une transaction",
          // Pastille seule : pas de libellé visible (il était rogné), le libellé accessible reste.
          tabBarLabel: () => null,
          tabBarIconStyle: { width: 44, height: 44 },
          // Barre de 49 px : padding réduit pour que la pastille de 44 px ne soit pas rognée.
          tabBarItemStyle: { paddingVertical: 2, justifyContent: "center" },
          tabBarIcon: ({ focused }) => <AddTabIcon focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="budgets"
        options={{
          title: "Budgets",
          tabBarButtonTestID: "onglet-budgets",
          tabBarAccessibilityLabel: "Budgets du mois",
          tabBarIcon: ({ color }) => <TabIcon symbol="%" color={color} />,
        }}
      />
      <Tabs.Screen
        name="reglages"
        options={{
          title: "Réglages",
          tabBarButtonTestID: "onglet-reglages",
          tabBarAccessibilityLabel: "Réglages",
          tabBarIcon: ({ color }) => <TabIcon symbol="⚙" color={color} />,
        }}
      />
    </Tabs>
  );
}
