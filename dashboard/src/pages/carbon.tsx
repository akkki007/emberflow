import { useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTip, Segmented } from "@/components/app/kv-table";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { pct, REGION_COLOR, REGIONS, useResult, type CarbonOverTime } from "@/lib/api";

const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };
const hourLabel = (h: number) => `Day ${Math.floor(h / 24) + 1} ${String(h % 24).padStart(2, "0")}:00`;
const xAxis = (hours: number[]) => (
  <XAxis dataKey="h" type="number" domain={[0, hours[hours.length - 1]]} ticks={hours.filter((h) => h % 12 === 0)}
    tickFormatter={(h) => (h % 24 === 0 ? `Day ${h / 24 + 1}` : "12:00")} tick={AXIS} tickLine={false}
    axisLine={{ stroke: "var(--color-border)" }} />
);

function Legend({ keys }: { keys: string[] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
      {keys.map((k) => (
        <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: REGION_COLOR[k] }} />{k}
        </span>
      ))}
    </div>
  );
}

export function CarbonPage() {
  const { data: c, error } = useResult<CarbonOverTime>("phase3/carbon.json");
  const policies = c ? Object.keys(c.share) : [];
  const [policy, setPolicy] = useState("jev_fixed");

  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 3 · Simulator" title="Carbon over time" />
        <EmptyState title="No phase-3 results yet" description="Run `uv run python -m sim.run`, then reload." />
      </>
    );
  }
  if (!c) return null;

  const intensity = c.hours.map((h, i) => ({ h, ...Object.fromEntries(REGIONS.map((r) => [r, c.intensity[r][i]])) }));
  const active = c.share[policy] ?? c.share[policies[0]];
  const shareKeys = [...REGIONS, "cache"].filter((k) => k in active);
  const share = c.hours.map((h, i) => ({ h, ...Object.fromEntries(shareKeys.map((k) => [k, active[k][i]])) }));
  const synthetic = Object.entries(c.source).filter(([, v]) => v === "synthetic").map(([k]) => k);
  const last = intensity[intensity.length - 1] as Record<string, number>;

  return (
    <>
      <PageHeader
        eyebrow="Phase 3 · Simulator"
        title="Carbon over time"
        description="Grid carbon intensity per node across the simulated days, and where each policy sent traffic hour by hour."
      />
      <WhyBox
        why="The same answer can emit ten times more CO₂ depending on where and when it is computed, because each country's electricity mix changes through the day. This page shows that variation."
        read="The top chart is how dirty each region's electricity is, hour by hour. The bottom chart shows where a chosen strategy sent requests over the same hours."
      />
      {synthetic.length > 0 && (
        <div className="ob-card-flat" style={{ padding: "12px 16px", marginBottom: 16, fontSize: 13, background: "var(--color-bg-tinted-yellow)", border: "none" }}>
          Synthetic carbon traces for {synthetic.join(", ")}: daily shapes anchored to published grid means. Drop Electricity Maps
          hourly CSVs into <code>data/raw/carbon/</code> to replace them.
        </div>
      )}

      <div className="ob-card-flat" style={{ padding: "22px 24px", marginBottom: 16 }}>
        <h3 style={{ marginBottom: 4 }}>Grid intensity</h3>
        <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 12 }}>gCO₂/kWh, hourly. TX swings with midday solar; FR stays nuclear-low.</p>
        <Legend keys={[...REGIONS]} />
        <div style={{ height: 280, marginTop: 12 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={intensity} margin={{ right: 72 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border-hairline)" />
              {xAxis(c.hours)}
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} />
              <Tooltip
                cursor={{ stroke: "var(--color-border-strong)" }}
                content={({ active: a, payload }) =>
                  a && payload?.length ? (
                    <ChartTip title={hourLabel((payload[0].payload as { h: number }).h)}
                      rows={payload.map((p) => [String(p.dataKey), `${Number(p.value).toFixed(0)} g`, REGION_COLOR[String(p.dataKey)]])} />
                  ) : null
                }
              />
              {REGIONS.map((r) => (
                <Line key={r} dataKey={r} stroke={REGION_COLOR[r]} strokeWidth={2} dot={false} isAnimationActive={false}
                  label={(p: { index?: number; x?: number | string; y?: number | string }) =>
                    p.index === intensity.length - 1 ? (
                      <text x={Number(p.x ?? 0) + 6} y={Number(p.y ?? 0) + 4} fontSize={12} fill="var(--color-fg-muted)">{r} {last[r].toFixed(0)}</text>
                    ) : <g />
                  } />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <div>
            <h3 style={{ marginBottom: 4 }}>Routing share</h3>
            <p style={{ fontSize: 13, color: "var(--color-fg-muted)" }}>Fraction of each hour's requests per destination.</p>
          </div>
          <Segmented value={policy in c.share ? policy : policies[0]} options={policies} onChange={setPolicy} />
        </div>
        <Legend keys={shareKeys} />
        <div style={{ height: 260, marginTop: 12 }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={share}>
              <CartesianGrid vertical={false} stroke="var(--color-border-hairline)" />
              {xAxis(c.hours)}
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} domain={[0, 1]} tickFormatter={(v) => pct(v, 0)} />
              <Tooltip
                cursor={{ stroke: "var(--color-border-strong)" }}
                content={({ active: a, payload }) =>
                  a && payload?.length ? (
                    <ChartTip title={hourLabel((payload[0].payload as { h: number }).h)}
                      rows={payload.map((p) => [String(p.dataKey), pct(p.value as number, 0), REGION_COLOR[String(p.dataKey)]])} />
                  ) : null
                }
              />
              {shareKeys.map((k) => (
                <Area key={k} dataKey={k} stackId="s" type="stepAfter" stroke="var(--color-bg-elevated)" strokeWidth={1}
                  fill={REGION_COLOR[k]} fillOpacity={0.9} isAnimationActive={false} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );
}
