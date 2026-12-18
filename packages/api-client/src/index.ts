/**
 * Client tRPC partagé Web / Mobile. Seul le TYPE du routeur est importé depuis l'API :
 * aucun code serveur n'est embarqué dans les applications.
 */
import type { AppRouter } from "@krab/api";
import { QueryClient } from "@tanstack/react-query";
import { type TRPCLink, createTRPCClient, httpBatchLink, loggerLink } from "@trpc/client";
import { createTRPCContext } from "@trpc/tanstack-react-query";
import superjson from "superjson";

export type { AppRouter };

export const { TRPCProvider, useTRPC, useTRPCClient } = createTRPCContext<AppRouter>();

export interface ClientOptions {
  apiUrl: string;
  /** Web : cookies (credentials: include). Mobile : en-têtes fournis par Better Auth Expo. */
  headers?: () => Record<string, string> | Promise<Record<string, string>>;
  credentials?: RequestCredentials;
  debug?: boolean;
}

export function createApiClient({
  apiUrl,
  headers,
  credentials = "include",
  debug = false,
}: ClientOptions) {
  const links: TRPCLink<AppRouter>[] = [];
  if (debug) links.push(loggerLink());
  links.push(
    httpBatchLink({
      url: `${apiUrl}/trpc`,
      transformer: superjson,
      // L'API refuse les lots de plus de 20 appels (maxBatchSize).
      maxItems: 20,
      headers,
      fetch: (input, init) => fetch(input, { ...init, credentials }),
    }),
  );
  return createTRPCClient<AppRouter>({ links });
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
    },
  });
}
