/**
 * Écritures : transactions, ventilations, transferts, ajustements (ADR 0005).
 * Chaque opération s'exécute dans UNE transaction SQL et recalcule les soldes concernés.
 * Les budgets et statistiques ne sont jamais stockés : ils sont recalculés à la lecture.
 */
import {
  type SQL,
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  schema,
  sql,
} from "@krab/db";
import { allocate, assertValidSplits, signedAmount } from "@krab/domain";
import type {
  balanceAdjustmentInput,
  transactionCreateInput,
  transactionListInput,
  transactionUpdateInput,
  transferCreateInput,
} from "@krab/validation";
import { TRPCError } from "@trpc/server";
import { uuidv7 } from "uuidv7";
import type { z } from "zod";
import {
  type Db,
  type Tx,
  assertOwned,
  assertProjectCategories,
  audit,
  notFound,
  lockAccounts,
  recomputeBalance,
} from "./common";

const { transaction, transactionSplit, account, category } = schema;

export type CreateInput = z.output<typeof transactionCreateInput>;
type UpdateInput = Omit<z.output<typeof transactionUpdateInput>, "id">;
type SplitRow = typeof transactionSplit.$inferSelect;

const abs = (v: bigint) => (v < 0n ? -v : v);

export const CONFLICT_MESSAGE = "Cette transaction a été modifiée ailleurs, recharge-la.";

/**
 * R3 : la modification ne fournit ni ventilations ni affectation unique (catégorie / projet) :
 * les ventilations existantes sont conservées.
 */
function keepsExistingSplits(input: CreateInput) {
  return (
    input.splits === undefined &&
    input.categoryId === undefined &&
    input.projectId === undefined &&
    input.projectCategoryId === undefined
  );
}

/**
 * R3 : répartit le nouveau montant (positif) au prorata des ventilations existantes, au centime,
 * avec la méthode du plus fort reste (`allocate`) : Σ ventilations = montant, exactement.
 */
export function rebalanceSplits(amount: bigint, existing: readonly SplitRow[]) {
  const shares = allocate(
    amount,
    existing.map((s) => abs(s.amount)),
  );
  if (shares.some((x) => x === 0n)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Montant trop faible pour conserver la ventilation : précise les ventilations.",
    });
  }
  return existing.map((s, i) => ({
    amount: shares[i]!,
    categoryId: s.categoryId,
    projectId: s.projectId,
    projectCategoryId: s.projectCategoryId,
    note: s.note,
  }));
}

export function buildSplits(input: CreateInput) {
  const sign = signedAmount(input.type, 1n); // -1n ou 1n
  const raw = input.splits?.length
    ? input.splits
    : [
        {
          amount: input.amount,
          categoryId: input.categoryId,
          projectId: input.projectId,
          projectCategoryId: input.projectCategoryId,
          note: null,
        },
      ];
  const splits = raw.map((s) => ({
    amount: s.amount * sign,
    categoryId: s.categoryId ?? null,
    projectId: s.projectId ?? null,
    projectCategoryId: s.projectCategoryId ?? null,
    note: s.note ?? null,
  }));
  const amount = signedAmount(input.type, input.amount);
  try {
    assertValidSplits(amount, splits);
  } catch (e) {
    throw new TRPCError({ code: "BAD_REQUEST", message: (e as Error).message });
  }
  return { amount, splits };
}

export async function validateRefs(
  db: Db,
  userId: string,
  input: CreateInput,
  splits: ReturnType<typeof buildSplits>["splits"],
  /** En modification : un compte ou moyen de paiement archivé reste accepté s'il n'a pas changé. */
  old?: { accountId: string; paymentMethodId: string | null },
) {
  await assertOwned(db, userId, "account", [input.accountId], {
    allowArchived: old?.accountId === input.accountId,
  });
  await assertOwned(
    db,
    userId,
    "category",
    splits.map((s) => s.categoryId),
    { allowArchived: true },
  );
  await assertOwned(
    db,
    userId,
    "project",
    splits.map((s) => s.projectId),
  );
  await assertOwned(db, userId, "paymentMethod", [input.paymentMethodId], {
    allowArchived: !!old && old.paymentMethodId === (input.paymentMethodId ?? null),
  });
  if (input.paymentMethodId) {
    const [pm] = await db
      .select({ accountId: schema.paymentMethod.accountId })
      .from(schema.paymentMethod)
      .where(eq(schema.paymentMethod.id, input.paymentMethodId));
    if (pm?.accountId !== input.accountId) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Ce moyen de paiement n'est pas rattaché à ce compte",
      });
    }
  }
  await assertProjectCategories(db, userId, splits);
  // Le type de catégorie doit correspondre : pas de catégorie de revenu sur une dépense.
  const catIds = splits.map((s) => s.categoryId).filter((x): x is string => !!x);
  if (catIds.length) {
    const kinds = await db
      .select({ kind: category.kind })
      .from(category)
      .where(inArray(category.id, catIds));
    const expected = input.type === "income" ? "income" : "expense";
    if (kinds.some((k) => k.kind !== expected)) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message:
          expected === "income"
            ? "Choisis une catégorie de revenu"
            : "Choisis une catégorie de dépense",
      });
    }
  }
  if (input.refundOfId) {
    if (input.type !== "refund")
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Seul un remboursement peut être lié à une dépense",
      });
    const [orig] = await db
      .select({ type: transaction.type })
      .from(transaction)
      .where(
        and(
          eq(transaction.id, input.refundOfId),
          eq(transaction.userId, userId),
          isNull(transaction.deletedAt),
        ),
      );
    if (!orig || orig.type !== "expense") throw notFound("Dépense d'origine");
  }
}

async function loadOwned(db: Db, userId: string, id: string, { lock = false } = {}) {
  const query = db
    .select()
    .from(transaction)
    .where(
      and(eq(transaction.id, id), eq(transaction.userId, userId), isNull(transaction.deletedAt)),
    );
  const [row] = lock ? await query.for("update") : await query;
  if (!row) throw notFound("Transaction");
  return row;
}

export async function createTransaction(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  input: CreateInput,
) {
  const { amount, splits } = buildSplits(input);
  return db.transaction(async (tx) => {
    await validateRefs(tx, userId, input, splits);
    await lockAccounts(tx, [input.accountId]);
    const [created] = await tx
      .insert(transaction)
      .values({
        userId,
        accountId: input.accountId,
        type: input.type,
        amount,
        date: input.date,
        label: input.label,
        payee: input.payee ?? null,
        paymentMethodId: input.paymentMethodId ?? null,
        refundOfId: input.refundOfId ?? null,
        status: input.status,
        isExceptional: input.isExceptional,
        note: input.note ?? null,
      })
      .returning();
    await tx
      .insert(transactionSplit)
      .values(splits.map((s) => ({ ...s, transactionId: created!.id })));
    await recomputeBalance(tx, input.accountId);
    await audit(tx, userId, "transaction", created!.id, "create", {
      amount,
      splits: splits.length,
    });
    return created!;
  });
}

export async function updateTransaction(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  id: string,
  { expectedUpdatedAt, ...input }: UpdateInput,
) {
  return db.transaction(async (tx) => {
    const first = await loadOwned(tx, userId, id);
    if (first.type === "transfer" || first.type === "adjustment") {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Un transfert ou un ajustement se supprime puis se recrée",
      });
    }
    if (input.refundOfId === id)
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: "Une transaction ne peut pas se rembourser elle-même",
      });
    // Appartenance du compte cible vérifiée AVANT le verrou : on ne verrouille jamais le compte
    // d'un autre utilisateur (validateRefs refait le contrôle complet plus bas).
    await assertOwned(tx, userId, "account", [input.accountId], { allowArchived: true });
    await lockAccounts(tx, [first.accountId, input.accountId]);
    // Relue sous verrou : toute écriture sur une transaction verrouille d'abord son compte,
    // la version lue ici ne peut donc plus changer avant la fin de cette transaction SQL.
    const old = await loadOwned(tx, userId, id, { lock: true });
    if (
      old.accountId !== first.accountId ||
      (expectedUpdatedAt && old.updatedAt.getTime() !== expectedUpdatedAt.getTime())
    ) {
      throw new TRPCError({ code: "CONFLICT", message: CONFLICT_MESSAGE });
    }
    let effective: CreateInput = input;
    let rebalanced = false;
    if (keepsExistingSplits(input)) {
      const existing = await tx
        .select()
        .from(transactionSplit)
        .where(eq(transactionSplit.transactionId, id))
        .orderBy(asc(transactionSplit.id));
      if (existing.length) {
        effective = { ...input, splits: rebalanceSplits(input.amount, existing) };
        rebalanced = input.amount !== abs(old.amount);
      }
    }
    const { amount, splits } = buildSplits(effective);
    await validateRefs(tx, userId, effective, splits, old);
    // Ventilations remplacées puis montant mis à jour : l'invariant est vérifié en fin de transaction SQL.
    await tx.delete(transactionSplit).where(eq(transactionSplit.transactionId, id));
    const [updated] = await tx
      .update(transaction)
      .set({
        accountId: input.accountId,
        type: input.type,
        amount,
        date: input.date,
        label: input.label,
        payee: input.payee ?? null,
        paymentMethodId: input.paymentMethodId ?? null,
        refundOfId: input.refundOfId ?? null,
        status: input.status,
        isExceptional: input.isExceptional,
        note: input.note ?? null,
      })
      .where(and(eq(transaction.id, id), eq(transaction.userId, userId)))
      .returning();
    await tx.insert(transactionSplit).values(splits.map((s) => ({ ...s, transactionId: id })));
    await recomputeBalance(tx, input.accountId);
    if (old.accountId !== input.accountId) await recomputeBalance(tx, old.accountId);
    await audit(tx, userId, "transaction", id, "update", {
      before: old.amount,
      after: amount,
      ...(rebalanced ? { rebalancedSplits: splits.length } : {}),
    });
    return updated!;
  });
}

/** Suppression logique (annulable). Un transfert supprime ses deux jambes. */
export async function deleteTransaction(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  id: string,
) {
  return setDeleted(db, userId, id, new Date());
}

export async function restoreTransaction(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  id: string,
) {
  return setDeleted(db, userId, id, null);
}

async function setDeleted(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  id: string,
  at: Date | null,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(transaction)
      .where(and(eq(transaction.id, id), eq(transaction.userId, userId)));
    if (!row || (at ? row.deletedAt !== null : row.deletedAt === null))
      throw notFound("Transaction");
    const where = row.transferId
      ? and(eq(transaction.transferId, row.transferId), eq(transaction.userId, userId))
      : eq(transaction.id, id);
    const legs = await tx
      .select({ accountId: transaction.accountId })
      .from(transaction)
      .where(where);
    await lockAccounts(
      tx,
      legs.map((l) => l.accountId),
    );
    const touched = await tx
      .update(transaction)
      .set({ deletedAt: at })
      .where(where)
      .returning({ accountId: transaction.accountId });
    for (const accountId of new Set(touched.map((t) => t.accountId)))
      await recomputeBalance(tx, accountId);
    await audit(tx, userId, "transaction", id, at ? "delete" : "restore");
    return { count: touched.length };
  });
}

export async function createTransfer(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  input: z.output<typeof transferCreateInput>,
) {
  return db.transaction(async (tx) => {
    await assertOwned(tx, userId, "account", [input.fromAccountId, input.toAccountId]);
    await lockAccounts(tx, [input.fromAccountId, input.toAccountId]);
    const transferId = uuidv7();
    const base = {
      userId,
      type: "transfer" as const,
      date: input.date,
      label: input.label,
      note: input.note ?? null,
      transferId,
    };
    const legs = await tx
      .insert(transaction)
      .values([
        { ...base, accountId: input.fromAccountId, amount: -input.amount },
        { ...base, accountId: input.toAccountId, amount: input.amount },
      ])
      .returning();
    await tx
      .insert(transactionSplit)
      .values(legs.map((l) => ({ transactionId: l.id, amount: l.amount })));
    await recomputeBalance(tx, input.fromAccountId);
    await recomputeBalance(tx, input.toAccountId);
    await audit(tx, userId, "transfer", transferId, "create", { amount: input.amount });
    return { transferId, legs };
  });
}

/** Rapproche le solde d'un compte du solde réel : l'écart devient une écriture d'ajustement, exclue des statistiques. */
export async function adjustBalance(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  input: z.output<typeof balanceAdjustmentInput>,
) {
  return db.transaction(async (tx) => {
    await assertOwned(tx, userId, "account", [input.accountId]);
    await lockAccounts(tx, [input.accountId]);
    await recomputeBalance(tx, input.accountId);
    const [acc] = await tx
      .select({ balance: account.currentBalance })
      .from(account)
      .where(eq(account.id, input.accountId));
    const diff = input.targetBalance - acc!.balance;
    if (diff === 0n) return { adjusted: false as const, diff };
    const [created] = await tx
      .insert(transaction)
      .values({
        userId,
        accountId: input.accountId,
        type: "adjustment",
        amount: diff,
        date: input.date,
        label: "Ajustement de solde",
        note: input.note ?? null,
      })
      .returning();
    await tx.insert(transactionSplit).values({ transactionId: created!.id, amount: diff });
    await recomputeBalance(tx, input.accountId);
    await audit(tx, userId, "account", input.accountId, "adjust", { diff });
    return { adjusted: true as const, diff, transaction: created! };
  });
}

export async function duplicateTransaction(
  db: Db & { transaction: Tx["transaction"] },
  userId: string,
  id: string,
  date: string,
) {
  const old = await loadOwned(db, userId, id);
  if (old.type === "transfer" || old.type === "adjustment") {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Seules les dépenses et revenus peuvent être dupliqués",
    });
  }
  const splits = await db
    .select()
    .from(transactionSplit)
    .where(eq(transactionSplit.transactionId, id));
  return createTransaction(db, userId, {
    type: old.type,
    accountId: old.accountId,
    amount: abs(old.amount),
    date,
    label: old.label,
    payee: old.payee,
    paymentMethodId: old.paymentMethodId,
    // R5 : une copie est « en attente » tant qu'elle n'est pas pointée.
    status: "pending",
    isExceptional: old.isExceptional,
    note: old.note,
    splits: splits.map((s) => ({
      amount: abs(s.amount),
      categoryId: s.categoryId,
      projectId: s.projectId,
      projectCategoryId: s.projectCategoryId,
      note: s.note,
    })),
  });
}

export async function listTransactions(
  db: Db,
  userId: string,
  f: z.output<typeof transactionListInput>,
) {
  const conds: (SQL | undefined)[] = [
    eq(transaction.userId, userId),
    isNull(transaction.deletedAt),
  ];
  if (f.from) conds.push(gte(transaction.date, f.from));
  if (f.to) conds.push(lte(transaction.date, f.to));
  if (f.accountId) conds.push(eq(transaction.accountId, f.accountId));
  // Sans filtre de compte, un transfert n'apparaît qu'une fois : par sa jambe sortante (montant < 0).
  else conds.push(or(ne(transaction.type, "transfer"), lt(transaction.amount, 0n)));
  if (f.types?.length) conds.push(inArray(transaction.type, f.types));
  if (f.search) {
    const q = `%${f.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(
      or(ilike(transaction.label, q), ilike(transaction.payee, q), ilike(transaction.note, q)),
    );
  }
  if (f.categoryId || f.projectId) {
    const sub: SQL[] = [eq(transactionSplit.transactionId, transaction.id)];
    if (f.categoryId) {
      sub.push(
        or(
          eq(transactionSplit.categoryId, f.categoryId),
          inArray(
            transactionSplit.categoryId,
            db
              .select({ id: category.id })
              .from(category)
              .where(and(eq(category.parentId, f.categoryId), eq(category.userId, userId))),
          ),
        )!,
      );
    }
    if (f.projectId) sub.push(eq(transactionSplit.projectId, f.projectId));
    conds.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(transactionSplit)
          .where(and(...sub)),
      ),
    );
  }
  const rows = await db
    .select()
    .from(transaction)
    .where(and(...conds))
    .orderBy(desc(transaction.date), desc(transaction.createdAt))
    .limit(f.limit + 1)
    .offset(f.offset);
  return {
    items: await withDetails(db, userId, rows.slice(0, f.limit)),
    hasMore: rows.length > f.limit,
  };
}

/** Une transaction de l'utilisateur, avec ses ventilations (404 si absente, supprimée ou d'un autre). */
export async function getTransaction(db: Db, userId: string, id: string) {
  const row = await loadOwned(db, userId, id);
  return (await withDetails(db, userId, [row]))[0]!;
}

/**
 * Ajoute les ventilations et, pour un transfert, le compte de l'autre jambe
 * (`counterpartAccountId` / `counterpartAccountName`) et le sens vu depuis `accountId`.
 */
async function withDetails(db: Db, userId: string, rows: (typeof transaction.$inferSelect)[]) {
  const splits = rows.length
    ? await db
        .select()
        .from(transactionSplit)
        .where(
          inArray(
            transactionSplit.transactionId,
            rows.map((r) => r.id),
          ),
        )
        .orderBy(asc(transactionSplit.id))
    : [];
  const byTx = Map.groupBy(splits, (s) => s.transactionId);
  const transferIds = rows.map((r) => r.transferId).filter((x): x is string => !!x);
  const otherLegs = transferIds.length
    ? await db
        .select({
          id: transaction.id,
          transferId: transaction.transferId,
          accountId: transaction.accountId,
          accountName: account.name,
        })
        .from(transaction)
        .innerJoin(account, eq(account.id, transaction.accountId))
        .where(
          and(
            inArray(transaction.transferId, transferIds),
            eq(transaction.userId, userId),
            eq(account.userId, userId),
          ),
        )
    : [];
  return rows.map((r) => {
    const other = r.transferId
      ? otherLegs.find((o) => o.transferId === r.transferId && o.id !== r.id)
      : undefined;
    return {
      ...r,
      splits: byTx.get(r.id) ?? [],
      counterpartAccountId: other?.accountId ?? null,
      counterpartAccountName: other?.accountName ?? null,
      transferDirection: r.transferId ? (r.amount < 0n ? ("out" as const) : ("in" as const)) : null,
    };
  });
}
