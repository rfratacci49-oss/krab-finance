/**
 * Import de relevés bancaires CSV (phase 6, règles I1 à I8). Le fichier est lu par le client
 * (`@krab/domain`, bank-import.ts) ; l'API ne reçoit que des lignes normalisées, par lots, et ne
 * conserve que les opérations créées (jamais le fichier).
 *
 * - Aperçu : pour chaque ligne, déjà importée (même clé), échéance prévue à valider, doublon
 *   probable d'une opération saisie à la main, ou nouvelle ; type et catégorie proposés d'après
 *   les opérations passées au libellé semblable.
 * - Import : une transaction SQL par lot ; chaque ligne devient une opération `source = import`
 *   portant son empreinte (`import_hash`, unique par compte), ou valide l'échéance prévue choisie.
 */
import { createHash } from "node:crypto";
import { and, desc, eq, gte, inArray, isNull, lte, ne, or, schema } from "@krab/db";
import { abs, labelSignature } from "@krab/domain";
import {
  type importCommitInput,
  type importPreviewInput,
  transactionCreateInput,
  transferCreateInput,
} from "@krab/validation";
import { TRPCError } from "@trpc/server";
import type { z } from "zod";
import { type Db, type Tx, assertOwned, lockAccounts } from "./common";
import { createTransaction, createTransfer } from "./ledger";
import { confirmInTx, lockUser } from "./recurring";

const { account, category, transaction, transactionSplit } = schema;

type DbWithTx = Db & { transaction: Tx["transaction"] };

/**
 * Fenêtres de rapprochement (jours) : banque vs saisie à la main ; banque vs échéance prévue ou
 * jambe de transfert (virement vers une autre banque : délais interbancaires, week-ends).
 */
export const DUPLICATE_WINDOW_DAYS = 3;
export const PLANNED_WINDOW_DAYS = 5;
/** Écart toléré avec le montant prévu d'une échéance (factures variables : 10 %). */
const PLANNED_TOLERANCE_PERCENT = 10n;

/** Empreinte d'une ligne pour un compte : la clé du client seule ne suffit pas (même relevé, autre compte). */
export function importHash(accountId: string, key: string): string {
  return createHash("sha256").update(`${accountId}\u0000${key}`).digest("hex");
}

const DAY = 86_400_000;
const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
const shift = (iso: string, days: number) =>
  new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);

export type PreviewStatus = "new" | "imported" | "planned" | "duplicate";
type Kind = "expense" | "income" | "refund" | "transfer";

interface Candidate {
  id: string;
  date: string;
  amount: bigint;
  label: string;
  status: string;
  type: string;
}

export async function previewImport(
  db: Db,
  userId: string,
  input: z.output<typeof importPreviewInput>,
) {
  await assertOwned(db, userId, "account", [input.accountId]);
  const hashes = input.rows.map((r) => importHash(input.accountId, r.key));
  const dates = input.rows.map((r) => r.date).sort();
  const from = shift(dates[0]!, -PLANNED_WINDOW_DAYS);
  const to = shift(dates.at(-1)!, PLANNED_WINDOW_DAYS);

  const [already, nearby, categories, transfers, accounts] = await Promise.all([
    // Par utilisateur : une opération importée puis déplacée vers un autre compte reste reconnue.
    db
      .select({ id: transaction.id, hash: transaction.importHash })
      .from(transaction)
      .where(and(eq(transaction.userId, userId), inArray(transaction.importHash, hashes))),
    db
      .select({
        id: transaction.id,
        date: transaction.date,
        amount: transaction.amount,
        label: transaction.label,
        status: transaction.status,
        type: transaction.type,
      })
      .from(transaction)
      .where(
        and(
          eq(transaction.userId, userId),
          eq(transaction.accountId, input.accountId),
          isNull(transaction.deletedAt),
          ne(transaction.type, "adjustment"),
          gte(transaction.date, from),
          lte(transaction.date, to),
        ),
      ),
    categoryHistory(db, userId),
    transferHistory(db, userId, input.accountId),
    db
      .select({ id: account.id, name: account.name })
      .from(account)
      .where(
        and(
          eq(account.userId, userId),
          isNull(account.deletedAt),
          isNull(account.archivedAt),
          ne(account.id, input.accountId),
        ),
      ),
  ]);
  const importedHashes = new Set(already.map((a) => a.hash));
  // Une opération déjà importée ne peut pas servir de doublon à une autre ligne.
  const used = new Set(already.map((a) => a.id));

  const status: PreviewStatus[] = hashes.map((h) => (importedHashes.has(h) ? "imported" : "new"));
  const match: (Candidate | null)[] = input.rows.map(() => null);

  /** Rapprochement un pour un, passe par passe, sur tout le lot. */
  const pass = (
    accept: (c: Candidate, row: (typeof input.rows)[number]) => boolean,
    result: PreviewStatus,
  ) => {
    input.rows.forEach((row, i) => {
      if (status[i] !== "new") return;
      const found = nearby
        .filter((c) => !used.has(c.id) && c.amount < 0n === row.amount < 0n && accept(c, row))
        .sort(
          (a, b) =>
            Number(abs(a.amount - row.amount) - abs(b.amount - row.amount)) ||
            dayDiff(a.date, row.date) - dayDiff(b.date, row.date),
        )[0];
      if (!found) return;
      used.add(found.id);
      status[i] = result;
      match[i] = found;
    });
  };
  const near = (c: Candidate, date: string, days: number) => dayDiff(c.date, date) <= days;
  // 1. Échéances au montant exact, puis 2. avec tolérance (factures variables).
  pass(
    (c, r) =>
      c.status === "planned" && c.amount === r.amount && near(c, r.date, PLANNED_WINDOW_DAYS),
    "planned",
  );
  pass(
    (c, r) =>
      c.status === "planned" &&
      near(c, r.date, PLANNED_WINDOW_DAYS) &&
      abs(c.amount - r.amount) * 100n <= abs(c.amount) * PLANNED_TOLERANCE_PERCENT,
    "planned",
  );
  // 3. Opérations déjà enregistrées (saisie à la main, autre import, jambe de transfert).
  pass(
    (c, r) =>
      c.status !== "planned" &&
      c.amount === r.amount &&
      near(c, r.date, c.type === "transfer" ? PLANNED_WINDOW_DAYS : DUPLICATE_WINDOW_DAYS),
    "duplicate",
  );

  const accountBySignature = accounts
    .map((a) => ({ id: a.id, sig: labelSignature(a.name) }))
    .filter((a) => a.sig.length >= 4);

  return input.rows.map((row, i) => {
    const sig = labelSignature(row.label);
    // Virement vers / depuis un de ses comptes : déjà fait pour ce libellé, ou nom du compte cité.
    const counterpart =
      transfers.get(sig) ??
      accountBySignature.find((a) => ` ${sig} `.includes(` ${a.sig} `))?.id ??
      null;
    const suggestion = categories.get(sig);
    let kind: Kind;
    if (counterpart) kind = "transfer";
    else if (row.amount < 0n) kind = "expense";
    else kind = suggestion?.kind === "expense" ? "refund" : "income";
    const categoryId =
      kind !== "transfer" &&
      suggestion &&
      (kind === "income" ? suggestion.kind === "income" : suggestion.kind === "expense")
        ? suggestion.categoryId
        : null;
    const m = match[i];
    return {
      key: row.key,
      status: status[i]!,
      match: m ? { id: m.id, date: m.date, amount: m.amount, label: m.label, type: m.type } : null,
      suggestedKind: kind,
      suggestedCategoryId: categoryId,
      suggestedCounterpartAccountId: counterpart,
    };
  });
}

/**
 * Dernière catégorie utilisée pour chaque signature de libellé (opérations non ventilées des
 * 3 000 dernières, hors transferts et ajustements).
 */
async function categoryHistory(db: Db, userId: string) {
  const rows = await db
    .select({
      id: transaction.id,
      label: transaction.label,
      categoryId: transactionSplit.categoryId,
      kind: category.kind,
    })
    .from(transaction)
    .innerJoin(transactionSplit, eq(transactionSplit.transactionId, transaction.id))
    .innerJoin(category, eq(category.id, transactionSplit.categoryId))
    .where(
      and(
        eq(transaction.userId, userId),
        eq(category.userId, userId),
        isNull(transaction.deletedAt),
        isNull(category.deletedAt),
        ne(transaction.status, "planned"),
        inArray(transaction.type, ["expense", "income", "refund"]),
      ),
    )
    .orderBy(desc(transaction.date), desc(transaction.createdAt))
    .limit(3000);
  const splitCount = new Map<string, number>();
  for (const r of rows) splitCount.set(r.id, (splitCount.get(r.id) ?? 0) + 1);
  const bySignature = new Map<string, { categoryId: string; kind: "expense" | "income" }>();
  for (const r of rows) {
    if (splitCount.get(r.id)! > 1 || !r.categoryId) continue;
    const sig = labelSignature(r.label);
    if (sig && !bySignature.has(sig))
      bySignature.set(sig, { categoryId: r.categoryId, kind: r.kind });
  }
  return bySignature;
}

/** Autre compte des derniers transferts de ce compte, par signature de libellé (500 derniers). */
async function transferHistory(db: Db, userId: string, accountId: string) {
  const legs = await db
    .select({ transferId: transaction.transferId, label: transaction.label })
    .from(transaction)
    .where(
      and(
        eq(transaction.userId, userId),
        eq(transaction.accountId, accountId),
        eq(transaction.type, "transfer"),
        isNull(transaction.deletedAt),
      ),
    )
    .orderBy(desc(transaction.date))
    .limit(500);
  const ids = legs.map((l) => l.transferId!).filter(Boolean);
  if (!ids.length) return new Map<string, string>();
  const others = await db
    .select({ transferId: transaction.transferId, accountId: transaction.accountId })
    .from(transaction)
    .innerJoin(account, eq(account.id, transaction.accountId))
    .where(
      and(
        eq(transaction.userId, userId),
        inArray(transaction.transferId, ids),
        ne(transaction.accountId, accountId),
        isNull(account.archivedAt),
        isNull(account.deletedAt),
      ),
    );
  const otherOf = new Map(others.map((o) => [o.transferId, o.accountId]));
  const bySignature = new Map<string, string>();
  for (const l of legs) {
    const sig = labelSignature(l.label);
    const other = otherOf.get(l.transferId);
    if (sig && other && !bySignature.has(sig)) bySignature.set(sig, other);
  }
  return bySignature;
}

export async function commitImport(
  db: DbWithTx,
  userId: string,
  input: z.output<typeof importCommitInput>,
) {
  const hashes = input.rows.map((r) => importHash(input.accountId, r.key));
  if (new Set(hashes).size !== hashes.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Lignes en double dans le lot" });
  }
  const plannedIds = input.rows.map((r) => r.plannedId).filter((x): x is string => !!x);
  if (new Set(plannedIds).size !== plannedIds.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Une échéance est visée par deux lignes" });
  }
  return db.transaction(async (tx) => {
    // Verrous : l'utilisateur (comme la validation des échéances), puis TOUS les comptes du lot en
    // une fois, dans l'ordre (les verrous repris ensuite par les écritures sont déjà tenus).
    await lockUser(tx, userId);
    const counterparts = [
      ...new Set(input.rows.map((r) => r.counterpartAccountId).filter((x): x is string => !!x)),
    ];
    if (counterparts.includes(input.accountId)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Un transfert vise un autre compte" });
    }
    await assertOwned(tx, userId, "account", [input.accountId, ...counterparts]);
    const plannedLegs = plannedIds.length
      ? await tx
          .select()
          .from(transaction)
          .where(
            and(
              eq(transaction.userId, userId),
              or(
                inArray(transaction.id, plannedIds),
                inArray(
                  transaction.transferId,
                  tx
                    .select({ t: transaction.transferId })
                    .from(transaction)
                    .where(
                      and(eq(transaction.userId, userId), inArray(transaction.id, plannedIds)),
                    ),
                ),
              ),
            ),
          )
      : [];
    const locked = [
      ...new Set([input.accountId, ...counterparts, ...plannedLegs.map((l) => l.accountId)]),
    ];
    await lockAccounts(tx, locked);

    const existing = new Set(
      (
        await tx
          .select({ hash: transaction.importHash })
          .from(transaction)
          .where(and(eq(transaction.userId, userId), inArray(transaction.importHash, hashes)))
      ).map((e) => e.hash),
    );

    let created = 0;
    let confirmed = 0;
    let skipped = 0;
    /** Lignes dont l'échéance n'est plus à valider : ni créées ni validées, à revoir par l'utilisateur. */
    const conflicts: string[] = [];
    for (const [i, row] of input.rows.entries()) {
      const hash = hashes[i]!;
      const line = `Ligne ${i + 1} du lot`;
      if (existing.has(hash)) {
        skipped++;
        continue;
      }
      const amount = abs(row.amount);
      let id: string;
      if (row.plannedId) {
        const leg = plannedLegFor(plannedLegs, row.plannedId, input.accountId, row);
        if (!leg) {
          conflicts.push(row.key);
          continue;
        }
        const done = await confirmInTx(
          tx,
          userId,
          { transactionId: row.plannedId, amount, date: row.date },
          { locked: new Set(locked) },
        );
        if (!done) {
          conflicts.push(row.key);
          continue;
        }
        id = leg.id;
        confirmed++;
      } else if (row.kind === "transfer") {
        const out = row.amount < 0n;
        const parsed = transferCreateInput.safeParse({
          fromAccountId: out ? input.accountId : row.counterpartAccountId,
          toAccountId: out ? row.counterpartAccountId : input.accountId,
          amount,
          date: row.date,
          label: row.label,
        });
        if (!parsed.success) throw badLine(line, parsed.error.issues[0]?.message);
        const t = await createTransfer(tx, userId, parsed.data);
        id = t.legs.find((l) => l.accountId === input.accountId)!.id;
        created++;
      } else {
        const parsed = transactionCreateInput.safeParse({
          accountId: input.accountId,
          type: row.kind,
          amount,
          date: row.date,
          label: row.label,
          categoryId: row.categoryId ?? null,
        });
        if (!parsed.success) throw badLine(line, parsed.error.issues[0]?.message);
        id = (await createTransaction(tx, userId, parsed.data)).id;
        created++;
      }
      await tx
        .update(transaction)
        .set({ source: "import", importHash: hash })
        .where(eq(transaction.id, id));
    }
    return { created, confirmed, skipped, conflicts };
  });
}

const badLine = (line: string, message = "Ligne invalide") =>
  new TRPCError({ code: "BAD_REQUEST", message: `${line} : ${message}` });

/**
 * Jambe de l'échéance sur le compte importé, encore prévue, de même sens que la ligne, dans la
 * fenêtre et la tolérance de l'aperçu ; null sinon (validée entre-temps, ignorée, autre compte…).
 */
function plannedLegFor(
  legs: (typeof transaction.$inferSelect)[],
  plannedId: string,
  accountId: string,
  row: { date: string; amount: bigint },
) {
  const main = legs.find((l) => l.id === plannedId);
  if (!main || main.deletedAt || main.status !== "planned") return null;
  const leg = legs.find(
    (l) =>
      (l.id === main.id || (main.transferId && l.transferId === main.transferId)) &&
      l.accountId === accountId &&
      l.amount < 0n === row.amount < 0n,
  );
  if (!leg || leg.id !== main.id) return null;
  if (dayDiff(leg.date, row.date) > PLANNED_WINDOW_DAYS) return null;
  if (abs(leg.amount - row.amount) * 100n > abs(leg.amount) * PLANNED_TOLERANCE_PERCENT)
    return null;
  return leg;
}
