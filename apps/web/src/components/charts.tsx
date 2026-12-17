"use client";

/**
 * Graphiques du tableau de bord (Recharts, ADR 0005).
 * Les montants sont convertis en nombre UNIQUEMENT pour le tracé (`toChartNumber`) ;
 * chaque point conserve sa valeur en centimes (`cents`) pour les infobulles et libellés (`formatMoney`).
 */
import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CHART_COLORS, axisMoney, toChartNumber } from "@/lib/chart";
import { formatMonth, formatMonthShort, money } from "@/lib/format";

interface Series {
  key: string;
  label: string;
  color: string;
}

/** Point de graphique : valeurs tracées (nombres) + valeurs exactes (centimes) pour l'affichage. */
type Point = { label: string; cents: Record<string, bigint> } & Record<string, unknown>;

function toPoint(label: string, values: Record<string, bigint>): Point {
  const point: Point = { label, cents: values };
  for (const [k, v] of Object.entries(values)) point[k] = toChartNumber(v);
  return point;
}

interface TooltipPayload {
  dataKey?: string | number;
  name?: string | number;
  color?: string;
  payload?: Point;
}

/** Infobulle commune : relit les centimes d'origine et les formate avec formatMoney. */
function MoneyTooltip({
  active,
  payload,
  label,
  labelFormatter,
}: {
  active?: boolean;
  payload?: readonly TooltipPayload[];
  label?: ReactNode;
  labelFormatter?: (label: string) => string;
}) {
  if (!active || !payload?.length) return null;
  const title = typeof label === "string" && labelFormatter ? labelFormatter(label) : label;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      {title ? <p className="mb-1 font-medium text-fg">{title}</p> : null}
      <ul className="flex flex-col gap-0.5">
        {payload.map((p) => {
          const cents = p.payload?.cents[String(p.dataKey)];
          return (
            <li key={String(p.dataKey)} className="flex items-center gap-2">
              <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
              <span className="text-fg-muted">{p.name}</span>
              <span className="ml-auto pl-3 font-medium text-fg tabular-nums">
                {cents !== undefined ? money(cents) : "—"}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const legendText = (value: string) => (
  <span style={{ color: "var(--kf-text-muted)" }}>{value}</span>
);

const axisProps = {
  tick: { fill: CHART_COLORS.muted, fontSize: 12 },
  tickLine: false,
  axisLine: false,
} as const;

/** Donut des dépenses par catégorie ; clic sur une part → `onSelect(categoryId)`. */
export function CategoryDonut({
  data,
  onSelect,
}: {
  data: readonly { categoryId: string | null; name: string; color: string; amount: bigint }[];
  onSelect?: (categoryId: string | null) => void;
}) {
  const points = data.map((d) => ({
    ...toPoint(d.name, { amount: d.amount }),
    color: d.color,
    categoryId: d.categoryId,
  }));
  return (
    <div className="h-64" role="img" aria-label="Répartition des dépenses par catégorie">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={points}
            dataKey="amount"
            nameKey="label"
            innerRadius="58%"
            outerRadius="90%"
            paddingAngle={1.5}
            stroke="var(--kf-surface)"
            strokeWidth={2}
            onClick={(entry) => {
              const p = entry as unknown as { payload?: { categoryId?: string | null } };
              onSelect?.(p.payload?.categoryId ?? null);
            }}
            className={onSelect ? "cursor-pointer" : undefined}
            isAnimationActive={false}
          >
            {points.map((p) => (
              <Cell key={p.label} fill={p.color} />
            ))}
          </Pie>
          <Tooltip content={<MoneyTooltip />} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Barres prévu / réel par ligne de budget. */
export function PlannedVsActualChart({
  data,
}: {
  data: readonly { name: string; planned: bigint; consumed: bigint }[];
}) {
  const points = data.map((d) => toPoint(d.name, { planned: d.planned, consumed: d.consumed }));
  const height = Math.max(160, points.length * 44 + 40);
  return (
    <div style={{ height }} role="img" aria-label="Prévu et réel par ligne de budget">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} layout="vertical" margin={{ left: 8, right: 16 }} barGap={2}>
          <CartesianGrid horizontal={false} stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
          <XAxis type="number" {...axisProps} tickFormatter={axisMoney} allowDecimals={false} />
          <YAxis type="category" dataKey="label" {...axisProps} width={110} />
          <Tooltip content={<MoneyTooltip />} cursor={{ fill: "var(--kf-surface-muted)" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          <Bar
            dataKey="planned"
            name="Prévu"
            fill={CHART_COLORS.muted}
            fillOpacity={0.45}
            radius={[0, 4, 4, 0]}
            barSize={12}
          />
          <Bar
            dataKey="consumed"
            name="Réel"
            fill={CHART_COLORS.primary}
            radius={[0, 4, 4, 0]}
            barSize={12}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Courbes mensuelles (évolution revenus / dépenses / épargne, ou patrimoine). */
export function MonthlyLineChart({
  data,
  series,
  label,
  height = 260,
}: {
  data: readonly ({ month: string } & Record<string, bigint | string>)[];
  series: readonly Series[];
  label: string;
  height?: number;
}) {
  const points = data.map((d) =>
    toPoint(
      d.month,
      Object.fromEntries(series.map((s) => [s.key, d[s.key] as bigint])) as Record<string, bigint>,
    ),
  );
  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ left: 8, right: 16, top: 8 }}>
          <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
          <XAxis dataKey="label" {...axisProps} tickFormatter={formatMonthShort} />
          <YAxis {...axisProps} tickFormatter={axisMoney} width={72} allowDecimals={false} />
          <Tooltip
            content={<MoneyTooltip labelFormatter={formatMonth} />}
            cursor={{ stroke: CHART_COLORS.border }}
          />
          {series.length > 1 ? (
            <Legend wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
          ) : null}
          {series.map((s) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Répartition des soldes par compte (barres horizontales, négatifs possibles). */
export function AccountBalancesChart({
  data,
}: {
  data: readonly { name: string; color: string | null; balance: bigint }[];
}) {
  const points = data.map((d) => ({
    ...toPoint(d.name, { balance: d.balance }),
    color: d.color ?? "var(--kf-primary)",
  }));
  const height = Math.max(140, points.length * 40 + 30);
  return (
    <div style={{ height }} role="img" aria-label="Soldes par compte">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} layout="vertical" margin={{ left: 8, right: 16 }}>
          <CartesianGrid horizontal={false} stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
          <XAxis type="number" {...axisProps} tickFormatter={axisMoney} allowDecimals={false} />
          <YAxis type="category" dataKey="label" {...axisProps} width={120} />
          <Tooltip content={<MoneyTooltip />} cursor={{ fill: "var(--kf-surface-muted)" }} />
          <Bar
            dataKey="balance"
            name="Solde"
            radius={[0, 4, 4, 0]}
            barSize={16}
            isAnimationActive={false}
          >
            {points.map((p) => (
              <Cell key={p.label} fill={p.color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
