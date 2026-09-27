import type { ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { Redundancy } from "@/lib/api";

const X_MIN = 0.2;
const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };

type Series = { key: string; label: string; color: string };
type Row = Record<string, number>;

function rows(h: Redundancy["histograms"], keys: string[]): Row[] {
  return h.bins.slice(0, -1).flatMap((lo, i) => {
    const x = +(lo + (h.bins[i + 1] - lo) / 2).toFixed(2);
    if (x < X_MIN) return [];
    const row: Row = { x, lo, hi: h.bins[i + 1] };
    for (const k of keys) row[k] = (h[k as keyof typeof h] as number[])[i];
    return [row];
  });
}

function ChartTooltip({ active, payload, series }: {
  active?: boolean;
  payload?: { payload: Row }[];
  series: Series[];
}) {
  if (!active || !payload?.length) return null;
  const r = payload[0].payload;
  return (
    <div
      style={{
        background: "var(--color-bg-elevated)",
        boxShadow: "var(--shadow-popover)",
        borderRadius: "var(--radius-3)",
        padding: "8px 10px",
        fontSize: 12,
        color: "var(--color-fg)",
        minWidth: 150,
      }}
    >
      <div style={{ color: "var(--color-fg-muted)", marginBottom: 4 }}>
        cosine {r.lo.toFixed(2)}–{r.hi.toFixed(2)}
      </div>
      {series.map((s) => (
        <div key={s.key} style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "space-between" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />
            {s.label}
          </span>
          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{r[s.key].toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

function Legend({ series }: { series: Series[] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
      {series.map((s) => (
        <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: s.color }} />
          {s.label}
        </span>
      ))}
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--color-grey-zone)", border: "1px solid var(--color-border)" }} />
        grey zone (ask Jev)
      </span>
    </div>
  );
}

function ChartCard({ title, description, series, children }: {
  title: string;
  description: string;
  series: Series[];
  children: ReactNode;
}) {
  return (
    <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
      <h3 style={{ marginBottom: 4 }}>{title}</h3>
      <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 14, lineHeight: 1.5 }}>{description}</p>
      <Legend series={series} />
      <div style={{ height: 260, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">
          {children as React.ReactElement}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function zones(cfg: Redundancy["config"]) {
  return [
    <ReferenceArea key="grey" x1={cfg.grey_lo} x2={cfg.grey_hi} fill="var(--color-grey-zone)" ifOverflow="visible" />,
    <ReferenceLine
      key="fixed"
      x={cfg.fixed_cosine}
      stroke="var(--color-fg-faint)"
      strokeDasharray="4 3"
      label={{ value: `fixed ${cfg.fixed_cosine}`, position: "insideTopLeft", fontSize: 11, fill: "var(--color-fg-muted)" }}
    />,
  ];
}

const xAxis = (
  <XAxis
    dataKey="x"
    type="number"
    domain={[X_MIN, 1]}
    ticks={[0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]}
    tick={AXIS}
    tickLine={false}
    axisLine={{ stroke: "var(--color-border)" }}
  />
);
const yAxis = <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} />;
const grid = <CartesianGrid vertical={false} stroke="var(--color-border-hairline)" />;

export function NearestNeighbourChart({ r }: { r: Redundancy }) {
  const series: Series[] = [
    { key: "nn_chat", label: "chat (ShareGPT)", color: "var(--color-series-1)" },
    { key: "nn_paraphrase", label: "paraphrase (QQP)", color: "var(--color-series-2)" },
  ];
  return (
    <ChartCard
      title="Nearest earlier request"
      description="For each request, the highest cosine to any request before it: the best the cache could offer, before any eviction."
      series={series}
    >
      <BarChart data={rows(r.histograms, series.map((s) => s.key))} barCategoryGap={1}>
        {grid}
        {zones(r.config)}
        {xAxis}
        {yAxis}
        <Tooltip cursor={{ fill: "var(--color-nav-active-bg)" }} content={<ChartTooltip series={series} />} />
        <Bar dataKey="nn_chat" stackId="s" fill={series[0].color} stroke="var(--color-bg-elevated)" strokeWidth={1} />
        <Bar dataKey="nn_paraphrase" stackId="s" fill={series[1].color} stroke="var(--color-bg-elevated)" strokeWidth={1} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ChartCard>
  );
}

export function PairCosineChart({ r }: { r: Redundancy }) {
  const series: Series[] = [
    { key: "qqp_duplicate", label: "duplicate: reuse is correct", color: "var(--color-series-1)" },
    { key: "qqp_not_duplicate", label: "not duplicate: false hit", color: "var(--color-series-2)" },
  ];
  return (
    <ChartCard
      title="Cosine between labelled QQP pairs"
      description={`Where right and wrong reuses overlap, a fixed threshold can't separate them. That overlap is Jev's job. AUC ${r.qqp_pairs.cosine_auc.toFixed(3)}.`}
      series={series}
    >
      <LineChart data={rows(r.histograms, series.map((s) => s.key))}>
        {grid}
        {zones(r.config)}
        {xAxis}
        {yAxis}
        <Tooltip cursor={{ stroke: "var(--color-border-strong)" }} content={<ChartTooltip series={series} />} />
        {series.map((s) => (
          <Line key={s.key} dataKey={s.key} type="monotone" stroke={s.color} strokeWidth={2} dot={false}
            activeDot={{ r: 4, stroke: "var(--color-bg-elevated)", strokeWidth: 2 }} />
        ))}
      </LineChart>
    </ChartCard>
  );
}
