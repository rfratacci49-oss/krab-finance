import { z } from "zod";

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
