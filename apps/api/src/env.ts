import { z } from "zod";

const proxyEntry = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);

/** Adresse IP seule ou plage CIDR valide (sans node:net : ce fichier est vu par les clients). */
export function isValidProxyEntry(entry: string): boolean {
  return proxyEntry.safeParse(entry).success;
}

const schema = z.object({
  DATABASE_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET doit faire au moins 32 caractères"),
  BETTER_AUTH_URL: z.url().default("http://localhost:3001"),
  API_PORT: z.coerce.number().int().default(3001),
  TRUSTED_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((s) =>
      s
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean),
    ),
  /**
   * Proxys inverses de confiance (adresses IP ou plages CIDR, séparées par des virgules). Vide
   * (défaut) : l'API est exposée directement, l'adresse du client est celle de la connexion TCP et
   * X-Forwarded-For est ignoré. Sinon, X-Forwarded-For n'est lu que si la connexion vient d'un de
   * ces proxys (voir client-ip.ts).
   */
  TRUSTED_PROXIES: z
    .string()
    .default("")
    .transform((s) =>
      s
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean),
    )
    .refine((list) => list.every(isValidProxyEntry), {
      message: "TRUSTED_PROXIES : adresses IP ou plages CIDR (ex. 10.0.0.5,10.0.1.0/24)",
    }),
  /** Durée maximale d'une requête SQL (ms) ; 0 = aucune limite. */
  DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(0).max(600_000).default(10_000),
  // Sûr par défaut : sans NODE_ENV explicite, on applique les protections de production.
  NODE_ENV: z.enum(["development", "test", "production"]).default("production"),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Configuration invalide :\n${z.prettifyError(parsed.error)}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    const insecure = [env.BETTER_AUTH_URL, ...env.TRUSTED_ORIGINS].filter(
      (u) => u.startsWith("http://") || u.includes("localhost"),
    );
    if (insecure.length) {
      throw new Error(
        `En production, les URL doivent être en https et publiques : ${insecure.join(", ")}`,
      );
    }
  }
  return env;
}
