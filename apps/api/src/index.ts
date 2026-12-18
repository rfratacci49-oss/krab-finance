import { serve } from "@hono/node-server";
import { createDb } from "@krab/db";
import { createApp } from "./app";
import { createAuth } from "./auth";
import { loadEnv } from "./env";

const env = loadEnv();
const { db } = createDb(env.DATABASE_URL, { statementTimeoutMs: env.DB_STATEMENT_TIMEOUT_MS });
const auth = createAuth(db, env);
const app = createApp({ db, auth, env });

serve({ fetch: app.fetch, port: env.API_PORT }, (info) => {
  console.log(`API Krab Finance : http://localhost:${info.port}`);
});
