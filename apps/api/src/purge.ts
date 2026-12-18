/**
 * Purge des données arrivées en fin de durée de conservation (docs/api.md, « Données personnelles »).
 * Usage : pnpm --filter @krab/api purge. À lancer régulièrement (aucune tâche planifiée fournie).
 */
import { createDb } from "@krab/db";
import { purgeExpiredData } from "./services/account-data";

const { db, client } = createDb(process.env.DATABASE_URL);
try {
  const result = await purgeExpiredData(db);
  console.log(JSON.stringify({ purge: result, at: new Date().toISOString() }));
} finally {
  await client.end();
}
