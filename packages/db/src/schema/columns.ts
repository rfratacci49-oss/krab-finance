import { bigint, char, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { uuidv7 } from "uuidv7";
import { user } from "./auth";

/** Clé primaire UUID v7 (triable, générable côté client pour le hors ligne). */
export const id = () =>
  uuid()
    .primaryKey()
    .$defaultFn(() => uuidv7());

/** Montant en centimes — ADR 0004. `mode: "bigint"` : jamais de `number`. */
export const money = () => bigint({ mode: "bigint" });

export const currency = () => char({ length: 3 }).notNull().default("EUR");

export const owner = () =>
  text()
    .notNull()
    .references(() => user.id, { onDelete: "cascade" });

export const timestamps = {
  createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
  /** Suppression logique (historique + synchronisation mobile). */
  deletedAt: timestamp({ withTimezone: true }),
};
