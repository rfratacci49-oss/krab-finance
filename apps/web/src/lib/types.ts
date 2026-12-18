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
export type RecurringRule = Outputs["recurring"]["list"][number];
export type Upcoming = Outputs["recurring"]["upcoming"];
export type UpcomingItem = Upcoming["items"][number];
export type Forecast = Outputs["account"]["forecast"];
export type GoalList = Outputs["goal"]["list"];
export type Goal = GoalList["goals"][number];
export type GoalAccount = GoalList["accounts"][number];
export type GoalSuggestion = Outputs["goal"]["suggestRecurring"];
