import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import type { Calibration } from "@/lib/api";

const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };
const grid = <CartesianGrid stroke="var(--color-border-hairline)" />;

type Series = { key: string; label: string; color: string };

function Legend({ series, extra }: { series: Series[]; extra?: string }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
      {series.map((s) => (
        <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: s.color }} />
          {s.label}
        </span>
      ))}
      {extra && (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 14, borderTop: "1px dashed var(--color-fg-faint)" }} />
          {extra}
        </span>
      )}
    </div>
  );
}

function Tip({ rows }: { rows: [string, string][] }) {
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
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
          <span style={{ color: "var(--color-fg-muted)" }}>{k}</span>
          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function Card({ title, description, legend, children }: {
  title: string;
  description: string;
  legend: React.ReactNode;
  children: React.ReactElement;
}) {
  return (
    <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
      <h3 style={{ marginBottom: 4 }}>{title}</h3>
      <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 14, lineHeight: 1.5 }}>{description}</p>
      {legend}
      <div style={{ height: 300, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const unit = (label: string) => ({
  type: "number" as const,
  domain: [0, 1] as [number, number],
  ticks: [0, 0.2, 0.4, 0.6, 0.8, 1],
  tick: AXIS,
  tickLine: false,
  axisLine: { stroke: "var(--color-border)" },
  label: { value: label, position: "insideBottom" as const, offset: -4, fontSize: 12, fill: "var(--color-fg-muted)" },
});

export function ReliabilityChart({ c }: { c: Calibration }) {
  const series: Series[] = [
    { key: "raw", label: `Jev raw · ECE ${c.raw.ece.toFixed(3)}`, color: "var(--color-series-1)" },
    { key: "isotonic", label: `isotonic · ECE ${c.isotonic.ece.toFixed(3)}`, color: "var(--color-series-2)" },
  ];
  return (
    <Card
      title="Reliability diagram"
      description={`Held-out labelled QQP pairs (n = ${c.n_test.toLocaleString()}). On the diagonal, a p of 0.8 means 80% of those reuses are correct.`}
      legend={<Legend series={series} extra="perfect calibration" />}
    >
      <LineChart margin={{ bottom: 12 }}>
        {grid}
        <XAxis dataKey="mean_p" {...unit("predicted p")} />
        <YAxis {...unit("")} width={36} />
        <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--color-fg-faint)" strokeDasharray="4 3" />
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const b = payload[0].payload as Calibration["raw"]["bins"][number];
            return <Tip rows={[["predicted p", b.mean_p.toFixed(2)], ["observed", b.freq.toFixed(2)], ["pairs", String(b.n)]]} />;
          }}
        />
        {series.map((s) => (
          <Line
            key={s.key}
            data={c[s.key as "raw" | "isotonic"].bins}
            dataKey="freq"
            stroke={s.color}
            strokeWidth={2}
            dot={{ r: 4, fill: s.color, stroke: "var(--color-bg-elevated)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </Card>
  );
}

export function CosineVsJevChart({ c, greyLo = 0.7, greyHi = 0.95 }: { c: Calibration; greyLo?: number; greyHi?: number }) {
  const series: Series[] = [
    { key: "dup", label: "duplicate: reuse is correct", color: "var(--color-series-1)" },
    { key: "not", label: "not duplicate: false hit", color: "var(--color-series-2)" },
  ];
  const pts = { dup: c.scatter.filter((d) => d.label), not: c.scatter.filter((d) => !d.label) };
  return (
    <Card
      title="Cosine vs Jev p"
      description="A sample of held-out pairs. Cosine alone can't split the colours in the grey zone; Jev's p should push them apart vertically."
      legend={<Legend series={series} />}
    >
      <ScatterChart margin={{ bottom: 12 }}>
        {grid}
        <ReferenceArea x1={greyLo} x2={greyHi} fill="var(--color-grey-zone)" />
        <XAxis dataKey="cosine" {...unit("cosine")} domain={[0.2, 1]} ticks={[0.2, 0.4, 0.6, 0.7, 0.8, 0.95, 1]} />
        <YAxis dataKey="p" {...unit("")} width={36} />
        <Tooltip
          cursor={{ strokeDasharray: "3 3", stroke: "var(--color-border-strong)" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as Calibration["scatter"][number];
            return <Tip rows={[["cosine", d.cosine.toFixed(3)], ["Jev p", d.p.toFixed(3)], ["label", d.label ? "duplicate" : "not duplicate"]]} />;
          }}
        />
        {series.map((s) => (
          <Scatter
            key={s.key}
            data={pts[s.key as "dup" | "not"]}
            fill={s.color}
            fillOpacity={0.7}
            stroke="var(--color-bg-elevated)"
            strokeWidth={1}
            shape="circle"
            isAnimationActive={false}
          />
        ))}
      </ScatterChart>
    </Card>
  );
}
