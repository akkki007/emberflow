import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ChartTip } from "@/components/app/kv-table";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { GatePill, StatCard } from "@/components/app/stat-card";
import { pct, POLICY_COLOR, useResult, type Phase4Summary, type Sweep } from "@/lib/api";

const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };
const KNOB: Record<string, string> = { semantic_fixed: "cos ≥", jev_fixed: "τ =", joint: "V =" };

function Legend({ keys }: { keys: [string, string][] }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
      {keys.map(([k, label]) => (
        <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: POLICY_COLOR[k] ?? k }} />{label}
        </span>
      ))}
    </div>
  );
}

function Card({ title, description, children, legend, height = 300 }: {
  title: string;
  description: string;
  children: React.ReactElement;
  legend?: React.ReactNode;
  height?: number;
}) {
  return (
    <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
      <h3 style={{ marginBottom: 4 }}>{title}</h3>
      <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 12, lineHeight: 1.5 }}>{description}</p>
      {legend}
      <div style={{ height, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
      </div>
    </div>
  );
}

export function JointPage() {
  const { data: s, error } = useResult<Phase4Summary>("phase4/summary.json");
  const { data: sw } = useResult<Sweep>("phase4/sweep.json");
  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 4 · Contribution" title="Joint policy" />
        <EmptyState title="No phase-4 results yet" description="Run `uv run python -m sim.phase4`, then reload." />
      </>
    );
  }
  if (!s) return null;

  const g = s.gate4;
  const j = s.runs.joint;
  const best = s.runs[g.best_baseline];
  const frontierKeys = ["semantic_fixed", "jev_fixed", "joint"] as const;
  const attribution = [
    { policy: "semantic_fixed", routing: -s.attribution.semantic_fixed.routing, cache: -s.attribution.semantic_fixed.cache },
    { policy: "joint", routing: -s.attribution.joint.routing, cache: -s.attribution.joint.cache },
  ];
  const jevPolicies = ["semantic_fixed", "jev_fixed", "joint", "joint_admission_gate"];
  const jevRows = sw
    ? sw.jev_g_grid.map((x) => ({
        x,
        ...Object.fromEntries(jevPolicies.map((p) => [p, sw.jev_carbon.find((r) => r.policy === p && r.jev_g_per_call === x)?.carbon_g_per_1k])),
      }))
    : [];
  const runs = Object.values(s.runs);
  const th: React.CSSProperties = { textAlign: "right", padding: "8px 0 8px 12px", fontWeight: 500, fontSize: 12, color: "var(--color-fg-muted)" };
  const td: React.CSSProperties = { textAlign: "right", padding: "9px 0 9px 12px", fontVariantNumeric: "tabular-nums" };

  return (
    <>
      <PageHeader
        eyebrow="Phase 4 · Contribution"
        title="Joint policy"
        description={`Drift-plus-penalty over cache and route actions with Jev's calibrated p. V = ${s.config.V}, ε = ${s.config.epsilon} (share of all answers that may be wrong cached answers), δ = ${g.delta.toFixed(3)}.`}
        actions={<GatePill pass={g.pass} />}
      />
      <WhyBox
        why="This is the project's main contribution. Instead of fixed rules, one policy decides both “reuse an old answer?” and “which region?” together, while keeping two promises: very few wrong answers, and fast replies on average."
        read="Top cards: how much carbon it saves against the best simple strategy, and whether the promises hold. On the first chart, lower-left is better: less carbon and fewer wrong answers. The bar chart splits the saving into “from the cache” and “from smarter routing”."
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 32 }}>
        <StatCard label={`Carbon vs ${g.best_baseline}`} value={`−${pct(g.carbon_cut_vs_best_baseline)}`}
          hint={`${j.carbon_g_per_1k.toFixed(1)} vs ${best.carbon_g_per_1k.toFixed(1)} g/1k`} />
        <StatCard label="Wrong answers / request" value={pct(j.labelled_wrong_per_request, 2)}
          hint={`labelled estimate · believed ${pct(j.believed_wrong_per_request, 2)} · bound ${pct(g.epsilon + g.delta, 1)}`} />
        <StatCard label="TTFT mean / p95" value={`${j.ttft_mean_ms.toFixed(0)} ms`}
          hint={`p95 ${j.ttft_p95_ms.toFixed(0)} ms · SLO ${s.config.l_slo_ms} ms mean`} />
        <StatCard label="Gap to fluid bound" value={`${(g.gap_to_bound + 1).toFixed(1)}×`}
          hint={`bound ${s.oracle.bound.carbon_g_per_1k.toFixed(1)} g/1k, ignores queueing`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.3fr 1fr", gap: 16, marginBottom: 16 }}>
        <Card
          title="Carbon vs wrong answers"
          description="Each policy traced along its own knob. Lower-left is better. Wrong answers are estimated from labelled QQP pairs × hit rate."
          legend={<Legend keys={frontierKeys.map((k) => [k, `${k} (${KNOB[k]})`])} />}
        >
          <ScatterChart margin={{ bottom: 16, right: 12 }}>
            <CartesianGrid stroke="var(--color-border-hairline)" />
            <XAxis type="number" dataKey="x" name="wrong" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--color-border)" }}
              tickFormatter={(v) => `${(v * 100).toFixed(1)}%`} domain={[0, "auto"]}
              label={{ value: "wrong answers per request", position: "insideBottom", offset: -8, fontSize: 12, fill: "var(--color-fg-muted)" }} />
            <YAxis type="number" dataKey="y" tick={AXIS} tickLine={false} axisLine={false} width={40} domain={["auto", "auto"]} />
            <Tooltip
              cursor={{ strokeDasharray: "3 3", stroke: "var(--color-border-strong)" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as { x: number; y: number; knob: number; policy: string; hit: number };
                return <ChartTip title={`${d.policy} · ${KNOB[d.policy]} ${d.knob}`}
                  rows={[["carbon", `${d.y.toFixed(1)} g/1k`], ["wrong / request", pct(d.x, 2)], ["hit rate", pct(d.hit)]]} />;
              }}
            />
            {frontierKeys.map((k) => (
              <Scatter key={k} name={k} line={{ stroke: POLICY_COLOR[k], strokeWidth: 2 }} fill={POLICY_COLOR[k]}
                stroke="var(--color-bg-elevated)" strokeWidth={2} isAnimationActive={false}
                data={s.frontier[k].filter((p) => p.labelled_wrong_per_request != null)
                  .map((p) => ({ x: p.labelled_wrong_per_request as number, y: p.carbon_g_per_1k, knob: p.knob, policy: k, hit: p.hit_rate }))
                  .sort((a, b) => a.x - b.x)} />
            ))}
          </ScatterChart>
        </Card>

        <Card
          title="Where the saving comes from"
          description={`CO₂ saved vs the same SLO router with no cache (${s.attribution.no_cache_router.toFixed(1)} g/1k), split into routing and cache.`}
          legend={<Legend keys={[["var(--color-series-1)", "cache"], ["var(--color-series-2)", "routing"]]} />}
          height={170}
        >
          <BarChart data={attribution} layout="vertical" margin={{ left: 8, right: 48 }} barCategoryGap={10}>
            <XAxis type="number" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v) => `${v.toFixed(0)} g`} />
            <YAxis type="category" dataKey="policy" tick={AXIS} tickLine={false} axisLine={false} width={110} />
            <Tooltip
              cursor={{ fill: "var(--color-nav-active-bg)" }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <ChartTip title={(payload[0].payload as { policy: string }).policy}
                    rows={payload.map((p) => [String(p.dataKey), `${Number(p.value).toFixed(1)} g/1k saved`,
                      p.dataKey === "cache" ? "var(--color-series-1)" : "var(--color-series-2)"])} />
                ) : null
              }
            />
            <Bar dataKey="cache" stackId="s" fill="var(--color-series-1)" stroke="var(--color-bg-elevated)" strokeWidth={2} />
            <Bar dataKey="routing" stackId="s" fill="var(--color-series-2)" stroke="var(--color-bg-elevated)" strokeWidth={2} radius={[0, 4, 4, 0]} />
          </BarChart>
        </Card>
      </div>

      {sw && (
        <div style={{ marginBottom: 16 }}>
          <Card
            title="Sensitivity to Jev's own carbon"
            description="Jev's per-call footprint is unpublished, so it is swept. The joint policy calls Jev only in the grey zone; the admission gate calls it on every routed answer."
            legend={<Legend keys={jevPolicies.map((p) => [p, p])} />}
            height={260}
          >
            <LineChart data={jevRows} margin={{ bottom: 16, right: 16 }}>
              <CartesianGrid vertical={false} stroke="var(--color-border-hairline)" />
              <XAxis dataKey="x" type="category" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--color-border)" }}
                label={{ value: "Jev gCO₂ per call", position: "insideBottom", offset: -8, fontSize: 12, fill: "var(--color-fg-muted)" }} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} />
              <Tooltip
                cursor={{ stroke: "var(--color-border-strong)" }}
                content={({ active, payload }) =>
                  active && payload?.length ? (
                    <ChartTip title={`Jev ${(payload[0].payload as { x: number }).x} g/call`}
                      rows={payload.map((p) => [String(p.dataKey), `${Number(p.value).toFixed(1)} g/1k`, POLICY_COLOR[String(p.dataKey)]])} />
                  ) : null
                }
              />
              {jevPolicies.map((p) => (
                <Line key={p} dataKey={p} stroke={POLICY_COLOR[p]} strokeWidth={2} isAnimationActive={false}
                  dot={{ r: 4, fill: POLICY_COLOR[p], stroke: "var(--color-bg-elevated)", strokeWidth: 2 }} />
              ))}
            </LineChart>
          </Card>
        </div>
      )}

      <div className="ob-card-flat" style={{ padding: "22px 24px", overflowX: "auto" }}>
        <h3 style={{ marginBottom: 12 }}>All policies at ε = {s.config.epsilon}</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 860 }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "left", paddingLeft: 0 }}>Policy</th>
              <th style={th}>g CO₂ / 1k</th>
              <th style={th}>$ / 1k</th>
              <th style={th}>TTFT mean</th>
              <th style={th}>TTFT p95</th>
              <th style={th}>Hit rate</th>
              <th style={th}>Wrong / request</th>
              <th style={th}>SLO</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.policy} style={{ borderTop: "1px solid var(--color-border-hairline)", background: r.policy === "joint" ? "var(--color-bg-soft)" : undefined }}>
                <td style={{ ...td, textAlign: "left", paddingLeft: 0, fontWeight: r.policy === "joint" ? 600 : 500 }}>{r.policy}</td>
                <td style={td}>{r.carbon_g_per_1k.toFixed(1)}</td>
                <td style={td}>{r.cost_usd_per_1k.toFixed(3)}</td>
                <td style={td}>{r.ttft_mean_ms.toFixed(0)} ms</td>
                <td style={td}>{r.ttft_p95_ms.toFixed(0)} ms</td>
                <td style={td}>{pct(r.hit_rate)}</td>
                <td style={td}>{r.labelled_wrong_per_request == null ? "—" : pct(r.labelled_wrong_per_request, 2)}</td>
                <td style={td}>
                  <span className="ob-pill" style={r.slo_met
                    ? { color: "var(--color-status-green)", background: "var(--color-status-green-bg)" }
                    : { color: "var(--color-status-red)", background: "var(--color-status-red-bg)" }}>
                    {r.slo_met ? "✓ met" : "✕ missed"}
                  </span>
                </td>
              </tr>
            ))}
            <tr style={{ borderTop: "1px solid var(--color-border-hairline)", color: "var(--color-fg-muted)" }}>
              <td style={{ ...td, textAlign: "left", paddingLeft: 0 }}>oracle (fluid bound)</td>
              <td style={td}>{s.oracle.bound.carbon_g_per_1k.toFixed(1)}</td>
              <td style={td}>—</td>
              <td style={td}>{s.oracle.bound.ttft_mean_ms.toFixed(0)} ms</td>
              <td style={td}>—</td>
              <td style={td}>{pct(s.oracle.bound.hit_rate)}</td>
              <td style={td}>≤ {pct(g.epsilon, 1)}</td>
              <td style={td}>—</td>
            </tr>
          </tbody>
        </table>
        <p style={{ fontSize: 12, color: "var(--color-fg-faint)", marginTop: 10, lineHeight: 1.5 }}>
          The oracle knows the future and ground truth, has an infinite cache and no queueing delay, so no online policy can reach it.
          Most of the gap is queueing: with only hourly capacity limits it can pile traffic onto the cleanest zone's small nodes, which in
          the real queue means multi-second waits.
        </p>
      </div>
    </>
  );
}
