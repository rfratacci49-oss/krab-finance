import type { AppRouter } from "@krab/api-client";
import type { inferRouterOutputs } from "@trpc/server";

/** Types de sortie de l'API (montants en `bigint`, centimes). */
export type Outputs = inferRouterOutputs<AppRouter>;
export type Category = Outputs["category"]["list"][number];
export type Account = Outputs["account"]["list"][number];
export type Project = Outputs["project"]["list"][number];
export type ProjectDetail = Outputs["project"]["get"];
export type TransactionItem = Outputs["transaction"]["list"]["items"][number];
export type Budget = NonNullable<Outputs["budget"]["get"]>;
export type BudgetLine = Budget["lines"][number];
