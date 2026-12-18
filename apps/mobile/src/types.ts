import type { useTRPC } from "@krab/api-client";

/** Types de sortie de l'API déduits du client tRPC (montants en `bigint`, centimes). */
type Api = ReturnType<typeof useTRPC>;
type Out<P> = P extends { "~types": { output: infer O } } ? O : never;

export type Account = Out<Api["account"]["list"]>[number];
export type Category = Out<Api["category"]["list"]>[number];
export type TransactionPage = Out<Api["transaction"]["list"]>;
export type TransactionItem = TransactionPage["items"][number];
export type Budget = NonNullable<Out<Api["budget"]["get"]>>;
export type BudgetLine = Budget["lines"][number];
export type Upcoming = Out<Api["recurring"]["upcoming"]>;
export type Occurrence = Upcoming["items"][number];
export type Forecast = Out<Api["account"]["forecast"]>;
export type GoalList = Out<Api["goal"]["list"]>;
export type Goal = GoalList["goals"][number];
