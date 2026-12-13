import { CartesianGrid, LabelList, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";

import { RouteTable } from "@/components/india/panels";
import { KV, LiveHead, PanelTitle, RequestSelect } from "@/components/live/live-shell";
import { fmtG, fmtMs } from "@/lib/india";
import { useInspected, useLiveCtx } from "@/lib/live-context";

const AXIS = { fontSize: 11, fill: "var(--color-fg-muted)" };

/** Live system · 03: every option the router weighed for one request, with each term of the estimate. */
export function RoutesPage() {
  const { topo, highlight, setHighlight } = useLiveCtx();
  const { d, routeRows, chosen, baseline, hitOption, joint } = useInspected();
  if (!topo) return null;

  const pick = routeRows.find((r) => r.node === chosen);
  const fast = routeRows.find((r) => r.node === baseline);
  const feasible = routeRows.filter((r) => r.feasible).length;
  const tag = (n: string) => (n === chosen ? " · chosen" : n === baseline ? " · fastest" : "");
  // Overloaded nodes can be minutes away; pin them to the right edge so the SLO region stays readable.
  const cap = Math.max(topo.slo_ms * 1.5, ...routeRows.filter((r) => r.feasible).map((r) => r.ttft_ms * 1.15));
  const pts = routeRows.map((r) => ({
    x: Math.min(r.ttft_ms, cap), ttft: r.ttft_ms, y: r.carbon_g * 1000, node: r.node, city: r.city, zone: r.zone, feasible: r.feasible, score: r.score.total,
    label: r.node + tag(r.node) + (r.ttft_ms > cap ? ` (${fmtMs(r.ttft_ms)} →)` : ""),
  }));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <LiveHead step="03" title="Route scoring"
        description={<>{joint
          ? "Joint drift-plus-penalty policy: reuse and all 15 nodes compete on one score, V·(CO₂/C̄ + w·cost/$̄) + Q·(1−p)·hit + Z·TTFT/SLO; nodes that miss the SLO rank last."
          : "Rules policy: reuse above a fixed similarity line, otherwise the lowest-CO₂ node whose expected first token meets the SLO."}{" "}
          {d ? "Numbers are those the router saw for the selected answer." : "No answer selected: this is the live preview, recomputed every 1.5 s."}</>}
        actions={<RequestSelect />} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        <Stat label={d && d.action !== "route" ? "Decision" : "Chosen node"}
          value={d && d.action !== "route" ? "Reuse (cache)" : pick ? `${pick.node} · ${pick.city}` : "—"}
          hint={d && d.action !== "route" ? (d.hit_est ? `${fmtMs(d.hit_est.ttft_ms)} · ${fmtG(d.hit_est.carbon_g)}` : undefined) : pick && `${fmtMs(pick.ttft_ms)} · ${fmtG(pick.carbon_g)} · ${pick.zone}`} />
        <Stat label="Latency-only baseline" value={fast ? `${fast.node} · ${fast.city}` : "—"} hint={fast && `${fmtMs(fast.ttft_ms)} · ${fmtG(fast.carbon_g)} · ${fast.zone}`} />
        <Stat label="Meet the SLO" value={`${feasible} / ${routeRows.length}`} hint={`first token ≤ ${topo.slo_ms} ms`} />
        <Stat label="CO₂ vs fastest" accent
          value={pick && fast ? `${pick.carbon_g <= fast.carbon_g ? "−" : "+"}${fmtG(Math.abs(fast.carbon_g - pick.carbon_g))}` : "—"}
          hint={pick && fast && fast.carbon_g > 0 ? `${(((fast.carbon_g - pick.carbon_g) / fast.carbon_g) * 100).toFixed(0)}% lower for this answer` : undefined} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(280px, 1fr)", gap: 16 }}>
        <div className="ob-card-flat" style={{ padding: 14 }}>
          <PanelTitle title="Carbon vs. first-token latency, all 15 nodes" hint={`lower-left is better · dashed line = ${topo.slo_ms} ms SLO · nodes past ${fmtMs(cap)} pinned right`} />
          <div style={{ height: 300 }}>
            <ResponsiveContainer>
              <ScatterChart margin={{ top: 10, right: 96, bottom: 18, left: 0 }}>
                <CartesianGrid stroke="var(--color-border-hairline)" />
                <XAxis type="number" dataKey="x" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--color-border)" }} domain={[0, Math.ceil(cap / 100) * 100]}
                  tickFormatter={(v) => `${v}`} label={{ value: "expected first token (ms)", position: "insideBottom", offset: -10, fontSize: 11, fill: "var(--color-fg-muted)" }} />
                <YAxis type="number" dataKey="y" tick={AXIS} tickLine={false} axisLine={false} width={48} domain={[0, "auto"]}
                  label={{ value: "CO₂ (mg)", angle: -90, position: "insideLeft", offset: 12, fontSize: 11, fill: "var(--color-fg-muted)" }} />
                <ReferenceLine x={topo.slo_ms} stroke="var(--color-status-red)" strokeDasharray="4 4" />
                <Tooltip cursor={{ strokeDasharray: "3 3" }} content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as (typeof pts)[number];
                  return (
                    <div className="ob-card" style={{ padding: "8px 10px", fontSize: 12, boxShadow: "var(--shadow-popover)", minWidth: 180 }}>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>{p.node} · {p.city} ({p.zone})</div>
                      <KV rows={[["First token", fmtMs(p.ttft)], ["CO₂", `${p.y.toFixed(1)} mg`], ["Meets SLO", p.feasible ? "yes" : "no"], ...(joint ? [["Joint score", p.score.toFixed(3)]] as [string, string][] : [])]} />
                    </div>
                  );
                }} />
                <Scatter data={pts} isAnimationActive={false}
                  shape={(props: { cx?: number; cy?: number; payload?: (typeof pts)[number] }) => {
                    const p = props.payload!;
                    const isPick = p.node === chosen;
                    const hl = highlight === p.node;
                    return <circle cx={props.cx} cy={props.cy} r={isPick || hl ? 7 : 5}
                      fill={isPick ? "var(--color-status-blue)" : p.feasible ? "var(--color-status-green)" : "var(--color-bg-elevated)"}
                      stroke={p.feasible ? (isPick ? "var(--color-fg)" : "var(--color-status-green)") : "var(--color-status-red)"} strokeWidth={hl ? 2.5 : 1.5}
                      onMouseEnter={() => setHighlight(p.node)} onMouseLeave={() => setHighlight(null)} />;
                  }}>
                  <LabelList dataKey="label" position="right" style={{ fontSize: 10, fill: "var(--color-fg-muted)" }} />
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <div style={{ display: "flex", gap: 16, fontSize: 11, color: "var(--color-fg-muted)", marginTop: 4 }}>
            <Dot fill="var(--color-status-blue)" stroke="var(--color-fg)" label="chosen" />
            <Dot fill="var(--color-status-green)" stroke="var(--color-status-green)" label="meets SLO" />
            <Dot fill="var(--color-bg-elevated)" stroke="var(--color-status-red)" label="misses SLO" />
          </div>
        </div>

        <div className="ob-card-flat" style={{ padding: 14 }}>
          <PanelTitle title="Semantic cache candidates" hint={d ? `${d.cache_size} entries searched` : undefined} />
          {!d ? (
            <p style={{ fontSize: 12.5, color: "var(--color-fg-muted)", lineHeight: 1.6, margin: 0 }}>
              Select an answer above to see the cached questions it was compared with: cosine similarity, Jev's
              probability that the cached answer is correct, and (joint policy) the reuse score that competed with the nodes.
            </p>
          ) : d.candidates.length === 0 ? (
            <p style={{ fontSize: 12.5, color: "var(--color-fg-muted)", margin: 0 }}>The cache was empty, so routing was the only option.</p>
          ) : (
            <>
              <table className="ef-table">
                <thead><tr><th>Cached question</th><th>cosine</th><th>Jev p</th>{joint && <th>score</th>}</tr></thead>
                <tbody>
                  {d.candidates.map((c, i) => (
                    <tr key={i}>
                      <td style={{ whiteSpace: "normal", maxWidth: 220 }}>{c.prompt}</td>
                      <td style={{ color: c.cosine >= d.rules.grey_hi ? "var(--color-status-green)" : c.cosine >= d.rules.grey_lo ? "var(--color-status-yellow)" : undefined }}>
                        {c.cosine.toFixed(3)}
                      </td>
                      <td>{c.jev_p != null ? c.jev_p.toFixed(2) : "—"}</td>
                      {joint && <td>{c.score ? c.score.total.toFixed(3) : "—"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ fontSize: 11, color: "var(--color-fg-faint)", marginTop: 8, lineHeight: 1.5 }}>
                ≥ {d.rules.grey_hi}: auto-hit · {d.rules.grey_lo}–{d.rules.grey_hi}: grey zone, Jev decides · &lt; {d.rules.grey_lo}: miss.
                {d.jev_called ? ` Jev called (${fmtMs(d.jev_ms)}).` : " Jev not called."}
              </div>
            </>
          )}
        </div>
      </div>

      <div className="ob-card-flat" style={{ padding: 14 }}>
        <PanelTitle title={joint ? "Options ranked by joint score" : "Options ranked by CO₂ within the SLO"} hint="hover a row to find the node on the chart" />
        <RouteTable rows={routeRows} chosen={chosen} baseline={baseline} slo={topo.slo_ms}
          highlight={highlight} onHighlight={setHighlight} joint={joint} hit={hitOption} />
      </div>
    </div>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string | false; accent?: boolean }) {
  return (
    <div className="ob-card-flat" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11.5, color: "var(--color-fg-muted)", marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600, fontFamily: "var(--font-display)", color: accent ? "var(--color-status-green)" : "var(--color-fg-display)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{value}</div>
      {hint && <div style={{ fontSize: 11.5, color: "var(--color-fg-faint)", marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

const Dot = ({ fill, stroke, label }: { fill: string; stroke: string; label: string }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
    <span style={{ width: 9, height: 9, borderRadius: 999, background: fill, border: `1.5px solid ${stroke}` }} />{label}
  </span>
);
