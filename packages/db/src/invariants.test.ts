/**
 * Tests d'intégration : invariants garantis par la base (contraintes + trigger différé).
 * Nécessite DATABASE_URL vers une base migrée (service PostgreSQL en CI, `pnpm db:up` en local).
 */
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "./index";
import { account, transaction, transactionSplit, user } from "./schema";

const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

suite("invariants de la base", () => {
  const { db, client } = createDb(url);
  const userId = `test-${crypto.randomUUID()}`;
  let accountId: string;

  beforeAll(async () => {
    await db.insert(user).values({ id: userId, name: "Test", email: `${userId}@example.test` });
    const [a] = await db
      .insert(account)
      .values({ userId, name: "Courant", type: "checking", openingDate: "2026-01-01" })
      .returning();
    accountId = a!.id;
  });

  afterAll(async () => {
    await db.delete(transaction).where(eq(transaction.userId, userId));
    await db.delete(user).where(eq(user.id, userId));
    await client.end();
  });

  const insertTx = (amount: bigint, splits: bigint[]) =>
    db.transaction(async (tx) => {
      const [t] = await tx
        .insert(transaction)
        .values({ userId, accountId, type: "expense", amount, date: "2026-01-15", label: "Test" })
        .returning();
      if (splits.length) {
        await tx
          .insert(transactionSplit)
          .values(splits.map((s) => ({ transactionId: t!.id, amount: s })));
      }
      return t!;
    });

  it("accepte des ventilations équilibrées", async () => {
    await expect(insertTx(-1000n, [-600n, -400n])).resolves.toBeDefined();
  });

  it("refuse des ventilations déséquilibrées", async () => {
    await expect(insertTx(-1000n, [-600n, -300n])).rejects.toThrow();
  });

  it("refuse une transaction sans ventilation", async () => {
    await expect(insertTx(-1000n, [])).rejects.toThrow();
  });

  it("refuse une dépense positive", async () => {
    await expect(insertTx(1000n, [1000n])).rejects.toThrow();
  });

  it("refuse de modifier le montant sans rééquilibrer", async () => {
    const t = await insertTx(-500n, [-500n]);
    await expect(
      db.update(transaction).set({ amount: -700n }).where(eq(transaction.id, t.id)),
    ).rejects.toThrow();
  });

  it("refuse de déplacer une ventilation vers une autre transaction", async () => {
    const a = await insertTx(-300n, [-300n]);
    const b = await insertTx(-200n, [-200n]);
    const [split] = await db
      .select()
      .from(transactionSplit)
      .where(eq(transactionSplit.transactionId, a.id));
    await expect(
      db
        .update(transactionSplit)
        .set({ transactionId: b.id })
        .where(eq(transactionSplit.id, split!.id)),
    ).rejects.toThrow();
  });

  it("conserve les centimes exacts au-delà de 2^53", async () => {
    const big = -(2n ** 60n);
    const t = await insertTx(big, [big]);
    const [row] = await db.select().from(transaction).where(eq(transaction.id, t.id));
    expect(row!.amount).toBe(big);
  });
});
