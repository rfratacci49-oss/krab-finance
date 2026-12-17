import { TRPCProvider, createApiClient, createQueryClient } from "@krab/api-client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { authClient } from "@/auth-client";
import { API_URL } from "@/env";

export default function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  const [trpcClient] = useState(() =>
    createApiClient({
      apiUrl: API_URL,
      credentials: "omit",
      headers: async (): Promise<Record<string, string>> => {
        const cookie = await authClient.getCookie();
        return cookie ? { Cookie: cookie } : {};
      },
    }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={trpcClient} queryClient={queryClient}>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }} />
      </TRPCProvider>
    </QueryClientProvider>
  );
}
