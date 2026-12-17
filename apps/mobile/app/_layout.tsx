import { TRPCProvider, createApiClient, createQueryClient } from "@krab/api-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { apiCredentials, apiHeaders } from "@/auth-client";
import { BiometricProvider } from "@/biometric";
import { OfflineBanner } from "@/components/OfflineBanner";
import { API_URL } from "@/env";
import { installReactQuerySync } from "@/sync";
import { useIsDark, useTheme } from "@/theme";

installReactQuerySync();

export default function RootLayout() {
  const c = useTheme();
  const dark = useIsDark();
  const [queryClient] = useState(createQueryClient);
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
