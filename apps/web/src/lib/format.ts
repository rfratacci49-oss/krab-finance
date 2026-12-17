import { formatMoney } from "@krab/domain";

export const money = (cents: bigint) => formatMoney(cents);
