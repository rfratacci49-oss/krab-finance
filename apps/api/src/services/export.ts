/**
 * Export des opérations en Excel (.xlsx) ou CSV.
 * Rien n'est stocké : le fichier est construit à la demande puis envoyé.
 *
 * Une ligne par ventilation : la somme de la colonne Montant d'une opération ventilée vaut son
 * montant, sans double comptage. Une opération sans ventilation (transfert, ajustement) donne une
 * ligne. Un transfert apparaît sur ses deux comptes (sortie et entrée), avec le type « Transfert »,
 * jamais comme dépense ou revenu. Les échéances prévues (non validées) et les opérations supprimées
 * sont exclues.
 *
 * Excel ajoute « Synthèse mensuelle » (mois complets, tous comptes, mêmes chiffres que le tableau de
 * bord ; omise si l'export est limité à un compte) et « Comptes » (solde actuel).
 */
import { and, asc, count, eq, gte, inArray, isNull, lte, ne, schema } from "@krab/db";
import { monthKeyOf, monthsBetween } from "@krab/domain";
import { ACCOUNT_TYPE_LABELS, PAYMENT_METHOD_LABELS, type exportInput } from "@krab/validation";
import type { z } from "zod";
import { buildCsv } from "../export/csv";
import {
  type XlsxCell,
  type XlsxColumn,
  type XlsxSheet,
  buildXlsx,
  date,
  money,
  month,
  text,
} from "../export/xlsx";
import { assertOwned, type Db } from "./common";
import { evolution } from "./stats";

const { account, category, paymentMethod, project, transaction, transactionSplit } = schema;

/** Au-delà, l'utilisateur est invité à réduire la période (mémoire et temps de réponse bornés). */
export const EXPORT_MAX_ROWS = 50_000;

const TYPE_LABELS = {
  expense: "Dépense",
  income: "Revenu",
  refund: "Remboursement",
  transfer: "Transfert",
  adjustment: "Ajustement de solde",
} as const;

const STATUS_LABELS = { planned: "Prévue", pending: "En attente", cleared: "Passée" } as const;

export const OPERATION_COLUMNS: readonly XlsxColumn[] = [
  { header: "Date", width: 12 },
  { header: "Compte", width: 22 },
  { header: "Type", width: 16 },
  { header: "Libellé", width: 32 },
  { header: "Bénéficiaire", width: 22 },
  { header: "Catégorie", width: 20 },
  { header: "Sous-catégorie", width: 20 },
  { header: "Projet", width: 18 },
  { header: "Montant", width: 14 },
  { header: "Devise", width: 8 },
  { header: "Compte de contrepartie", width: 22 },
  { header: "Moyen de paiement", width: 20 },
  { header: "Statut", width: 11 },
  { header: "Exceptionnelle", width: 14 },
  { header: "Note", width: 30 },
  { header: "Référence", width: 38 },
];

export const SUMMARY_COLUMNS: readonly XlsxColumn[] = [
  { header: "Mois (complet, tous comptes)", width: 26 },
  { header: "Revenus", width: 14 },
  { header: "Dépenses", width: 14 },
  { header: "Capacité d'épargne", width: 18 },
  { header: "Versé sur l'épargne", width: 18 },
  { header: "Patrimoine fin de mois", width: 22 },
];

export const ACCOUNT_COLUMNS: readonly XlsxColumn[] = [
  { header: "Compte", width: 24 },
  { header: "Type", width: 22 },
  { header: "Solde actuel", width: 14 },
  { header: "Devise", width: 8 },
  { header: "Inclus dans le patrimoine", width: 22 },
];

export class ExportTooLargeError extends Error {
  constructor(max: number) {
    super(`Plus de ${max.toLocaleString("fr-FR")} lignes : réduis la période.`);
  }
}

/** Lignes de la feuille « Opérations » (ordre chronologique). */
export async function operationRows(
  db: Db,
  userId: string,
  f: { from: string; to: string; accountId?: string | undefined },
  maxRows = EXPORT_MAX_ROWS,
): Promise<XlsxCell[][]> {
  if (f.accountId) await assertOwned(db, userId, "account", [f.accountId], { allowArchived: true });
  const conds = [
    eq(transaction.userId, userId),
    isNull(transaction.deletedAt),
    ne(transaction.status, "planned"),
    gte(transaction.date, f.from),
    lte(transaction.date, f.to),
  ];
  if (f.accountId) conds.push(eq(transaction.accountId, f.accountId));

  const txs = await db
    .select()
    .from(transaction)
    .where(and(...conds))
    .orderBy(asc(transaction.date), asc(transaction.createdAt), asc(transaction.id))
    .limit(maxRows + 1);
  if (txs.length > maxRows) throw new ExportTooLargeError(maxRows);

  // Borne réelle avant tout chargement : une opération peut compter jusqu'à 20 ventilations.
  const [splitCount] = await db
    .select({ n: count() })
    .from(transactionSplit)
    .innerJoin(transaction, eq(transaction.id, transactionSplit.transactionId))
    .where(and(...conds));
  if ((splitCount?.n ?? 0) > maxRows) throw new ExportTooLargeError(maxRows);

  const [accounts, categories, projects, methods] = await Promise.all([
    db
      .select({ id: account.id, name: account.name })
      .from(account)
      .where(eq(account.userId, userId)),
    db
      .select({ id: category.id, name: category.name, parentId: category.parentId })
      .from(category)
      .where(eq(category.userId, userId)),
    db
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(eq(project.userId, userId)),
    db
      .select({ id: paymentMethod.id, name: paymentMethod.name, type: paymentMethod.type })
      .from(paymentMethod)
      .where(eq(paymentMethod.userId, userId)),
  ]);
  const accountName = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const projectName = new Map(projects.map((p) => [p.id, p.name]));
  const methodLabel = new Map(
    methods.map((m) => [m.id, `${m.name} (${PAYMENT_METHOD_LABELS[m.type]})`]),
  );

  const splits = [];
  for (let i = 0; i < txs.length; i += 5_000) {
    const ids = txs.slice(i, i + 5_000).map((t) => t.id);
    splits.push(
      ...(await db
        .select({
          transactionId: transactionSplit.transactionId,
          amount: transactionSplit.amount,
          categoryId: transactionSplit.categoryId,
          projectId: transactionSplit.projectId,
          note: transactionSplit.note,
        })
        .from(transactionSplit)
        .where(inArray(transactionSplit.transactionId, ids))
        .orderBy(asc(transactionSplit.id))),
    );
  }
  const splitsByTx = Map.groupBy(splits, (s) => s.transactionId);

  // Contrepartie des transferts : l'autre jambe, même hors période ou hors compte filtré.
  const transferIds = [...new Set(txs.map((t) => t.transferId).filter((x): x is string => !!x))];
  const legs = [];
  for (let i = 0; i < transferIds.length; i += 5_000) {
    legs.push(
      ...(await db
        .select({
          id: transaction.id,
          transferId: transaction.transferId,
          accountId: transaction.accountId,
        })
        .from(transaction)
        .where(
          and(
            eq(transaction.userId, userId),
            inArray(transaction.transferId, transferIds.slice(i, i + 5_000)),
          ),
        )),
    );
  }

  const legsByTransfer = Map.groupBy(legs, (l) => l.transferId);

  const rows: XlsxCell[][] = [];
  for (const t of txs) {
    const other = t.transferId
      ? legsByTransfer.get(t.transferId)?.find((l) => l.id !== t.id)
      : undefined;
    const lines = splitsByTx.get(t.id);
    const parts = lines?.length
      ? lines
      : [{ amount: t.amount, categoryId: null, projectId: null, note: null }];
    for (const s of parts) {
      const cat = s.categoryId ? categoryById.get(s.categoryId) : undefined;
      const parent = cat?.parentId ? categoryById.get(cat.parentId) : undefined;
      rows.push([
        date(t.date),
        text(accountName.get(t.accountId)),
        text(TYPE_LABELS[t.type]),
        text(t.label),
        text(t.payee),
        text(parent ? parent.name : cat?.name),
        text(parent ? cat?.name : null),
        text(s.projectId ? projectName.get(s.projectId) : null),
        money(s.amount),
        text(t.currency),
        text(other ? accountName.get(other.accountId) : null),
        text(t.paymentMethodId ? methodLabel.get(t.paymentMethodId) : null),
        text(STATUS_LABELS[t.status]),
        text(t.isExceptional ? "Oui" : null),
        text([t.note, s.note].filter(Boolean).join(" · ") || null),
        text(t.id),
      ]);
    }
    if (rows.length > maxRows) throw new ExportTooLargeError(maxRows);
  }
  return rows;
}

/** Feuille « Synthèse » : mêmes chiffres que le tableau de bord (statistiques existantes). */
async function summaryRows(db: Db, userId: string, from: string, to: string) {
  const start = monthKeyOf(from);
  const end = monthKeyOf(to);
  const series = await evolution(db, userId, end, monthsBetween(start, end) + 1);
  return series.map((m) => [
    month(m.month),
    money(m.income),
    money(m.expense),
    money(m.savingsCapacity),
    money(m.savings),
    money(m.netWorth),
  ]);
}

async function accountRows(db: Db, userId: string, accountId?: string) {
  const list = await db
    .select()
    .from(account)
    .where(
      and(
        eq(account.userId, userId),
        isNull(account.deletedAt),
        accountId ? eq(account.id, accountId) : undefined,
      ),
    )
    .orderBy(asc(account.sortOrder), asc(account.name));
  return list.map((a) => [
    text(a.name),
    text(ACCOUNT_TYPE_LABELS[a.type]),
    money(a.currentBalance),
    text(a.currency),
    text(a.includeInNetWorth ? "Oui" : "Non"),
  ]);
}

export interface ExportFile {
  filename: string;
  contentType: string;
  body: Buffer | string;
}

export async function buildExport(
  db: Db,
  userId: string,
  input: z.output<typeof exportInput>,
  { maxRows = EXPORT_MAX_ROWS }: { maxRows?: number } = {},
): Promise<ExportFile> {
  const operations = await operationRows(db, userId, input, maxRows);
  const base = `krab-finance-operations-${input.from}-au-${input.to}`;
  if (input.format === "csv") {
    return {
      filename: `${base}.csv`,
      contentType: "text/csv; charset=utf-8",
      body: buildCsv(OPERATION_COLUMNS, operations),
    };
  }
  const sheets: XlsxSheet[] = [
    { name: "Opérations", columns: OPERATION_COLUMNS, rows: operations },
  ];
  // La synthèse couvre tous les comptes : omise quand l'export est limité à un compte, pour ne
  // jamais mettre côte à côte des totaux impossibles à rapprocher.
  if (!input.accountId) {
    sheets.push({
      name: "Synthèse mensuelle",
      columns: SUMMARY_COLUMNS,
      rows: await summaryRows(db, userId, input.from, input.to),
    });
  }
  sheets.push({
    name: "Comptes",
    columns: ACCOUNT_COLUMNS,
    rows: await accountRows(db, userId, input.accountId),
  });
  return {
    filename: `${base}.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    body: await buildXlsx(sheets),
  };
}
