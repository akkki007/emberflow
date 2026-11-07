import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTip } from "@/components/app/kv-table";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { GatePill } from "@/components/app/stat-card";
import { byZone, pct, REGION_COLOR, REGIONS, useResult, type Phase3Summary, type RunSummary } from "@/lib/api";

const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };

function MetricBars({ title, description, runs, metric, format, slo }: {
  title: string;
  description: string;
  runs: RunSummary[];
  metric: keyof RunSummary;
  format: (v: number) => string;
  slo?: number;
}) {
  return (
    <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
      <h3 style={{ marginBottom: 4 }}>{title}</h3>
      <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 12, lineHeight: 1.5 }}>{description}</p>
      <div style={{ height: 34 * runs.length + 30 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={runs} layout="vertical" margin={{ left: 8, right: 56 }} barCategoryGap={6}>
            <CartesianGrid horizontal={false} stroke="var(--color-border-hairline)" />
            <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => format(v)} />
            <YAxis type="category" dataKey="policy" tick={AXIS} tickLine={false} axisLine={false} width={110} />
            {slo !== undefined && (
              <ReferenceLine x={slo} stroke="var(--color-fg-faint)" strokeDasharray="4 3"
                label={{ value: "SLO", position: "top", fontSize: 11, fill: "var(--color-fg-muted)" }} />
            )}
            <Tooltip
              cursor={{ fill: "var(--color-nav-active-bg)" }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <ChartTip title={(payload[0].payload as RunSummary).policy}
                    rows={[[title, format(payload[0].value as number)]]} />
                ) : null
              }
            />
            <Bar dataKey={metric as string} fill="var(--color-series-1)" radius={[0, 4, 4, 0]}
              label={{ position: "right", fontSize: 12, fill: "var(--color-fg-muted)", formatter: (v: unknown) => format(Number(v)) }} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function RunsPage() {
  const { data: s, error } = useResult<Phase3Summary>("phase3/summary.json");
  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 3 · Simulator" title="Run comparison" />
        <EmptyState title="No phase-3 results yet" description="Run `uv run python -m sim.run`, then reload." />
      </>
    );
  }
  if (!s) return null;
  const runs = Object.values(s.runs);
  const th: React.CSSProperties = { textAlign: "right", padding: "8px 0 8px 12px", fontWeight: 500, fontSize: 12, color: "var(--color-fg-muted)" };
  const td: React.CSSProperties = { textAlign: "right", padding: "9px 0 9px 12px", fontVariantNumeric: "tabular-nums" };

  return (
    <>
      <PageHeader
        eyebrow="Phase 3 · Simulator"
        title="Run comparison"
        description={`Every baseline over the same ${runs[0].n.toLocaleString()}-request trace. M/G/c queue per node, TTFT SLO ${s.config.l_slo_ms} ms mean, LRU cache of ${s.config.cache_capacity.toLocaleString()} entries.`}
        actions={<GatePill pass={s.gate3.pass} />}
      />
      <WhyBox
        why="To prove our idea helps, we need simpler strategies to beat. Each baseline does one obvious thing: always the fastest region, always the greenest, or a simple cache. This page shows what each one costs."
        read="Lower carbon is better, but only counts if the strategy still meets the speed target (the SLO column). “Where requests went” shows which region each strategy used."
      />

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 16 }}>
        <MetricBars title="Carbon per 1,000 requests" description="Grams CO₂, including Jev's own calls." runs={runs}
          metric="carbon_g_per_1k" format={(v) => `${v.toFixed(0)} g`} />
        <MetricBars title="Mean time to first token" description="Dashed line is the SLO. carbon_only ignores it."
          runs={runs} metric="ttft_mean_ms" format={(v) => `${v.toFixed(0)} ms`} slo={s.config.l_slo_ms} />
      </div>

      <div className="ob-card-flat" style={{ padding: "22px 24px", marginBottom: 16, overflowX: "auto" }}>
        <h3 style={{ marginBottom: 12 }}>All metrics</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 820 }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "left", paddingLeft: 0 }}>Policy</th>
              <th style={th}>g CO₂ / 1k</th>
              <th style={th}>$ / 1k</th>
              <th style={th}>TTFT p50</th>
              <th style={th}>TTFT p95</th>
              <th style={th}>Hit rate</th>
              <th style={th}>False hits (labelled)</th>
              <th style={th}>Jev calls / req</th>
              <th style={th}>SLO</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.policy} style={{ borderTop: "1px solid var(--color-border-hairline)" }}>
                <td style={{ ...td, textAlign: "left", paddingLeft: 0, fontWeight: 500 }}>{r.policy}</td>
                <td style={td}>{r.carbon_g_per_1k.toFixed(1)}</td>
                <td style={td}>{r.cost_usd_per_1k.toFixed(3)}</td>
                <td style={td}>{r.ttft_p50_ms.toFixed(0)} ms</td>
                <td style={td}>{r.ttft_p95_ms.toFixed(0)} ms</td>
                <td style={td}>{pct(r.hit_rate)}</td>
                <td style={td}>{r.false_hit_rate_labelled == null ? "—" : `${pct(r.false_hit_rate_labelled)} of ${r.labelled_hits}`}</td>
                <td style={td}>{r.jev_calls_per_request.toFixed(3)}</td>
                <td style={td}>
                  <span className="ob-pill" style={r.slo_met
                    ? { color: "var(--color-status-green)", background: "var(--color-status-green-bg)" }
                    : { color: "var(--color-status-red)", background: "var(--color-status-red-bg)" }}>
                    {r.slo_met ? "✓ met" : "✕ missed"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
        <h3 style={{ marginBottom: 4 }}>Where requests went</h3>
        <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 12 }}>Share of all requests served by each node or from cache.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: "var(--color-fg-muted)", marginBottom: 10 }}>
          {[...REGIONS, "cache"].map((k) => (
            <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: REGION_COLOR[k] }} />{k}
            </span>
          ))}
        </div>
        <div style={{ height: 34 * runs.length + 30 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={runs.map((r) => ({ policy: r.policy, ...byZone(r.route_share), cache: r.hit_rate }))}
              layout="vertical" margin={{ left: 8, right: 16 }} barCategoryGap={6} stackOffset="expand"
            >
              <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => pct(v, 0)} />
              <YAxis type="category" dataKey="policy" tick={AXIS} tickLine={false} axisLine={false} width={110} />
              <Tooltip
                cursor={{ fill: "var(--color-nav-active-bg)" }}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <ChartTip title={(payload[0].payload as { policy: string }).policy}
                      rows={payload.map((p) => [String(p.dataKey), pct(p.value as number), REGION_COLOR[String(p.dataKey)]])} />
                  ) : null
                }
              />
              {[...REGIONS, "cache"].map((k) => (
                <Bar key={k} dataKey={k} stackId="s" fill={REGION_COLOR[k]} stroke="var(--color-bg-elevated)" strokeWidth={2} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </>
  );
}
