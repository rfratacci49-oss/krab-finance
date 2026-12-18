import { TRPCProvider, createApiClient, createQueryClient } from "@krab/api-client";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Stack, router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { apiCredentials, apiHeaders } from "@/auth-client";
import { BiometricProvider } from "@/biometric";
import { OfflineBanner } from "@/components/OfflineBanner";
import { API_URL } from "@/env";
import { isUnauthorized } from "@/errors";
import { installReactQuerySync } from "@/sync";
import { useIsDark, useTheme } from "@/theme";

installReactQuerySync();

/**
 * Client React Query partagé (mêmes options que le Web) avec une règle globale :
 * une erreur UNAUTHORIZED (session expirée ou révoquée) vide le cache et renvoie à la connexion.
 */
function createMobileQueryClient() {
  let redirecting = false;
  const onError = (error: unknown) => {
    if (!isUnauthorized(error) || redirecting) return;
    redirecting = true;
    // Différé : on ne vide pas le cache pendant qu'il notifie l'erreur.
    setTimeout(() => {
      client.clear();
      router.replace("/connexion");
      redirecting = false;
    }, 0);
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: createQueryClient().getDefaultOptions(),
  });
  return client;
}

export default function RootLayout() {
  const c = useTheme();
  const dark = useIsDark();
  const [queryClient] = useState(createMobileQueryClient);
  const [trpcClient] = useState(() =>
    createApiClient({ apiUrl: API_URL, credentials: apiCredentials, headers: apiHeaders }),
  );
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
          <BiometricProvider>
            <StatusBar style={dark ? "light" : "dark"} />
            <View style={{ flex: 1, backgroundColor: c.background }}>
              <OfflineBanner />
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: c.background },
                }}
              />
            </View>
          </BiometricProvider>
        </TRPCProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
