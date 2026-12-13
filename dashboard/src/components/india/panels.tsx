import { Check, Minus, X } from "lucide-react";

import type { Admission, Decision, Receipt } from "@/lib/chat";
import {
  LOAD_COLOR, ZONE_ORDER, fmtG, fmtInr, fmtMs, intensityColor, loadLevel, setSurge,
  type Debts, type History, type LiveState, type Policy, type RouteRow, type Score, type Topology,
} from "@/lib/india";

const muted = { color: "var(--color-fg-muted)" } as const;
const faint = { color: "var(--color-fg-faint)" } as const;

/* ───────────── Decision trace: the request's path, one step at a time ───────────── */

type StepState = "done" | "skip" | "active" | "todo" | "fail";

function Step({ n, title, state, children }: { n: number; title: string; state: StepState; children?: React.ReactNode }) {
  const tone = state === "done" ? "var(--color-fg)" : state === "fail" ? "var(--color-status-red)" : "var(--color-fg-faint)";
  return (
    <li style={{ display: "grid", gridTemplateColumns: "22px 1fr", gap: 10, paddingBottom: 14 }}>
      <span style={{
        width: 22, height: 22, borderRadius: 999, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 600,
        border: `1.5px solid ${tone}`, color: state === "done" ? "var(--color-bg)" : tone,
        background: state === "done" ? "var(--color-fg)" : "var(--color-bg-elevated)",
        animation: state === "active" ? "pulse 1.2s ease-in-out infinite" : undefined,
      }}>
        {state === "done" ? <Check size={12} strokeWidth={3} /> : state === "skip" ? <Minus size={12} /> : state === "fail" ? <X size={12} /> : n}
      </span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 500, color: state === "todo" || state === "skip" ? "var(--color-fg-faint)" : "var(--color-fg)", lineHeight: "22px" }}>{title}</div>
        {children && <div style={{ fontSize: 12, ...muted, lineHeight: 1.55, marginTop: 2 }}>{children}</div>}
      </div>
    </li>
  );
}

export function DecisionTrace({ d, r, a, streaming }: { d?: Decision; r?: Receipt; a?: Admission; streaming?: boolean }) {
  if (!d) {
    return <ol style={{ listStyle: "none", padding: 0, margin: 0 }}>
      <Step n={1} title="Locating you and reading the grid" state={streaming ? "active" : "todo"} />
      <Step n={2} title="Searching the semantic cache" state="todo" />
      <Step n={3} title="Verifying a reuse" state="todo" />
      <Step n={4} title="Scoring the options" state="todo" />
      <Step n={5} title="Serving the answer" state="todo" />
    </ol>;
  }
  const hit = d.action !== "route";
  const joint = d.policy === "joint";
  const best = d.candidates[0];
  const chosen = d.routes.find((x) => x.node === d.region);
  const feasible = d.routes.filter((x) => x.feasible).length;
  const greyNoJev = !d.jev_called && !d.jev_available && !!best && best.cosine >= d.rules.grey_lo && best.cosine < d.rules.grey_hi;
  const where = d.user.source === "geoip" ? "located by IP" : d.user.source === "default" ? "default location: pick yours above" : "you picked it";
  return (
    <ol style={{ listStyle: "none", padding: 0, margin: 0 }}>
      <Step n={1} title={`You are in ${d.user.city}, ${d.user.state}`} state="done">
        Grid zone <b>{d.user.zone}</b> ({where}). Your cache edge is <b>{d.user.edge}</b>, the nearest node.
      </Step>
      <Step n={2} title="Semantic cache lookup" state="done">
        Question embedded in {fmtMs(d.embed_ms)}, compared with {d.cache_size} cached question{d.cache_size === 1 ? "" : "s"}.{" "}
        {best ? <>Closest match: cosine <b>{best.cosine.toFixed(3)}</b>
          {best.cosine >= d.rules.grey_hi && !d.rules.follow_up ? ` (≥ ${d.rules.grey_hi}, safe to reuse)`
            : best.cosine >= d.rules.grey_lo ? ` (grey zone ${d.rules.grey_lo}–${d.rules.grey_hi})` : ` (< ${d.rules.grey_lo}, miss)`}
        </> : "The cache is empty."}
        {best && <CosineBar c={best.cosine} lo={d.rules.grey_lo} hi={d.rules.grey_hi} />}
      </Step>
      <Step n={3} title={d.jev_called ? "Jev checked the grey-zone matches" : greyNoJev ? "Jev unavailable" : "No verification needed"}
        state={d.jev_called ? (d.action === "jev_cache" ? "done" : "fail") : "skip"}>
        {d.jev_called
          ? <>Probability the cached answer is right: <b>{d.jev_p?.toFixed(2)}</b>, in {fmtMs(d.jev_ms)}.
            {joint ? ` Reuse is allowed above p ${d.rules.p_min}; the score decides.` : ` Threshold τ = ${d.rules.tau}: ${d.action === "jev_cache" ? "reused" : "rejected"}.`}</>
          : greyNoJev ? "No TYPESAFE_API_KEY, so a grey-zone match can't be verified and counts as a miss."
            : d.action === "cache" ? "Similarity is above the auto-hit line." : "No cached question was close enough to be worth checking."}
      </Step>
      <Step n={4} title={joint ? `Joint score: reuse vs 15 nodes (${feasible} meet the SLO)` : hit ? "Routing skipped" : `Scored 15 nodes, ${feasible} meet the ${d.rules.slo_ms} ms SLO`}
        state={hit && !joint ? "skip" : "done"}>
        {joint && <div>{d.reason}.</div>}
        {hit ? (!joint && "The answer comes from the cache at your edge, so no data centre runs the model.")
          : chosen && <>Picked <b>{chosen.node}</b> ({chosen.city}, {chosen.zone}): expected first token {fmtMs(chosen.ttft_ms)}, {fmtG(chosen.carbon_g)} CO₂.
            {" "}Latency-only routing would pick <b>{d.baseline_region}</b>.</>}
      </Step>
      <Step n={5} title={r ? (hit ? "Served from cache" : r.dry_run ? `Dry run on ${r.node}` : `Answered by ${r.node}`) : "Streaming the answer"} state={r ? "done" : "active"}>
        {r && <>{r.dry_run && "No OPENAI_API_KEY: the delay is the node's modelled one and the text is a placeholder. "}
          First token in <b>{fmtMs(r.ttft_ms)}</b>, {fmtG(r.carbon_g)} CO₂, {fmtInr(r.cost_inr)}.
          {a && (a.admitted
            ? ` Saved to the cache${a.by === "rules" ? " by keyword rules (Jev unavailable)" : ""}${a.persisted ? "" : ", this session only"}.`
            : ` Not cached (${Object.entries(a.flags).filter(([, p]) => p >= 0.5).map(([k]) => k.replace("_", "-")).join(", ")}).`)}
          {joint && <> Debts now Q {r.debts_after.Q.toFixed(2)}, Z {r.debts_after.Z.toFixed(2)}.</>}</>}
      </Step>
    </ol>
  );
}

function CosineBar({ c, lo, hi }: { c: number; lo: number; hi: number }) {
  const x = (v: number) => `${Math.max(0, Math.min(1, v)) * 100}%`;
  return (
    <div style={{ position: "relative", height: 18, marginTop: 6, maxWidth: 320 }}>
      <div style={{ position: "absolute", top: 6, left: 0, right: 0, height: 6, borderRadius: 3, background: "var(--color-nav-active-bg)" }} />
      <div style={{ position: "absolute", top: 6, left: x(lo), width: `${(hi - lo) * 100}%`, height: 6, background: "var(--color-status-yellow-bg)", border: "1px solid var(--color-status-yellow)", borderRadius: 2 }} />
      <div style={{ position: "absolute", top: 6, left: x(hi), right: 0, height: 6, background: "var(--color-status-green-bg)", borderRadius: "0 3px 3px 0" }} />
      <div style={{ position: "absolute", top: 1, left: x(c), width: 2, height: 16, background: "var(--color-fg)", transform: "translateX(-1px)" }} />
    </div>
  );
}

/* ───────────── Route table: every option, every term of the estimate ───────────── */

export type HitOption = { label: string; ttft_ms: number; carbon_g: number; score?: Score; chosen: boolean };

export function RouteTable({ rows, chosen, baseline, slo, highlight, onHighlight, joint, hit }: {
  rows: RouteRow[]; chosen: string | null; baseline: string; slo: number;
  highlight: string | null; onHighlight: (n: string | null) => void;
  joint: boolean; hit?: HitOption | null;
}) {
  const sorted = [...rows].sort((a, b) => Number(b.feasible) - Number(a.feasible) ||
    (joint ? a.score.total - b.score.total : a.carbon_g - b.carbon_g));
  const pill = (text: string, color: string, bg: string) => (
    <span className="ob-pill" style={{ marginLeft: 6, padding: "0 6px", fontSize: 10, color, background: bg }}>{text}</span>
  );
  return (
    <div style={{ overflowX: "auto" }}>
      <table className="ef-table">
        <thead>
          <tr>
            <th>Option</th><th>Grid g/kWh</th><th>Load</th><th>RTT</th><th>Queue wait</th><th>Prefill</th>
            <th>First token</th><th>CO₂ est.</th><th>SLO</th>
            {joint && <th title="V·(CO₂/C̄ + w·cost/$̄) + Q·(1−p)·hit + Z·TTFT/SLO">Joint score</th>}
          </tr>
        </thead>
        <tbody>
          {joint && hit && (
            <tr style={{ background: hit.chosen ? "var(--color-status-green-bg)" : undefined }}>
              <td>
                <span style={{ fontWeight: hit.chosen ? 600 : 500 }}>Reuse</span><span style={{ ...faint, marginLeft: 6 }}>{hit.label}</span>
                {hit.chosen && pill("chosen", "var(--color-status-green)", "var(--color-bg-elevated)")}
              </td>
              <td colSpan={5} style={{ ...faint, textAlign: "left" }}>cached answer at your edge, no model run</td>
              <td style={{ fontWeight: 500 }}>{fmtMs(hit.ttft_ms)}</td>
              <td>{fmtG(hit.carbon_g)}</td>
              <td><Check size={13} style={{ color: "var(--color-status-green)" }} /></td>
              <td><ScoreCell s={hit.score} /></td>
            </tr>
          )}
          {sorted.map((r) => (
            <tr key={r.node} onMouseEnter={() => onHighlight(r.node)} onMouseLeave={() => onHighlight(null)}
              style={{ background: r.node === chosen ? "var(--color-status-blue-bg)" : highlight === r.node ? "var(--color-nav-active-bg)" : undefined }}>
              <td>
                <span style={{ fontWeight: r.node === chosen ? 600 : 500 }}>{r.node}</span>
                <span style={{ ...faint, marginLeft: 6 }}>{r.city}</span>
                {r.node === chosen && pill("chosen", "var(--color-status-blue)", "var(--color-bg-elevated)")}
                {r.node === baseline && r.node !== chosen && pill("fastest", "var(--color-fg-muted)", "var(--color-status-gray-bg)")}
              </td>
              <td><span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 2, background: intensityColor(r.intensity), marginRight: 5 }} />{r.intensity.toFixed(0)}</td>
              <td style={muted}>{Math.min(r.in_system, r.servers)}/{r.servers}{r.in_system > r.servers ? ` +${r.in_system - r.servers}` : ""}</td>
              <td>{fmtMs(r.rtt_ms)}</td>
              <td style={{ color: r.wait_ms > 0.5 ? "var(--color-status-red)" : undefined }}>{r.wait_ms > 0.5 ? fmtMs(r.wait_ms) : "0"}</td>
              <td style={muted}>{fmtMs(r.prefill_ms)}</td>
              <td style={{ fontWeight: 500 }}>{fmtMs(r.ttft_ms)}</td>
              <td>{fmtG(r.carbon_g)}</td>
              <td>{r.feasible ? <Check size={13} style={{ color: "var(--color-status-green)" }} /> : <X size={13} style={{ color: "var(--color-status-red)" }} />}</td>
              {joint && <td><ScoreCell s={r.score} /></td>}
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ fontSize: 11, ...faint, marginTop: 8, lineHeight: 1.5 }}>
        {joint ? <>Joint policy: nodes meeting the {slo} ms SLO first, then lowest score; the best reuse (if any) competes on the same score. Hover a score for its terms.</>
          : <>Rules policy: nodes meeting the {slo} ms first-token SLO, then lowest CO₂.</>}{" "}
        Estimates assume a 380-token answer (trace mean).
      </div>
    </div>
  );
}

function ScoreCell({ s }: { s?: Score }) {
  if (!s) return <span style={faint}>—</span>;
  return (
    <span title={`V·(CO₂/C̄ + w·cost/$̄) ${s.carbon_cost.toFixed(3)} + Q·(1−p) ${s.quality.toFixed(3)} + Z·TTFT/SLO ${s.latency.toFixed(3)}`}
      style={{ fontWeight: 500, borderBottom: "1px dotted var(--color-border-strong)", cursor: "help" }}>
      {s.total.toFixed(3)}
    </span>
  );
}

/* ───────────── Fleet: live queues per node, surge controls, grid history ───────────── */

export function FleetPanel({ topo, live, history, highlight, onHighlight }: {
  topo: Topology; live: LiveState | null; history: History | null;
  highlight: string | null; onHighlight: (n: string | null) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {ZONE_ORDER.map((z) => {
        const g = live?.grid[z];
        const surge = live?.surge[z] ?? 1;
        return (
          <div key={z} style={{ display: "grid", gridTemplateColumns: "160px 1fr 150px", gap: 12, alignItems: "center", paddingBottom: 10, borderBottom: "1px solid var(--color-border-hairline)" }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{topo.zones[z].name} <span style={faint}>{z}</span></div>
              <div style={{ fontSize: 12, ...muted, fontVariantNumeric: "tabular-nums" }}>
                {g ? <>
                  <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 2, background: intensityColor(g.carbon_intensity), marginRight: 5 }} />
                  {g.carbon_intensity.toFixed(0)} g/kWh{g.source === "synthetic" ? " *" : ""}{g.renewable_pct != null ? ` · ${g.renewable_pct.toFixed(0)}% renew.` : ""}
                </> : "—"}
              </div>
              <Spark points={history?.zones[z] ?? []} />
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {topo.nodes.filter((n) => n.zone === z).map((n) => {
                const l = live?.nodes[n.id];
                return (
                  <div key={n.id} onMouseEnter={() => onHighlight(n.id)} onMouseLeave={() => onHighlight(null)}
                    style={{ padding: "5px 8px", borderRadius: "var(--radius-3)", border: `1px solid ${highlight === n.id ? "var(--color-fg)" : "var(--color-border-hairline)"}`, minWidth: 104, background: "var(--color-bg-elevated)" }}>
                    <div style={{ fontSize: 11, display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <b style={{ fontWeight: 600 }}>{n.id}</b><span style={faint}>{n.city}</span>
                    </div>
                    <Slots servers={n.servers} busy={l?.busy ?? 0} queued={l?.queued ?? 0} level={loadLevel(l)} demo={l?.demo_in_flight ?? 0} />
                  </div>
                );
              })}
            </div>
            <label style={{ fontSize: 11, ...muted }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>Demand</span><b style={{ color: "var(--color-fg)", fontVariantNumeric: "tabular-nums" }}>×{surge.toFixed(1)}</b></div>
              <input type="range" min={0} max={8} step={0.5} value={surge} onChange={(e) => setSurge(z, Number(e.target.value))}
                style={{ width: "100%", accentColor: "var(--color-fg)" }} aria-label={`Simulated demand in ${topo.zones[z].name}`} />
            </label>
          </div>
        );
      })}
      <div style={{ fontSize: 11, ...faint, lineHeight: 1.55 }}>
        Squares are servers (filled = busy), dots are requests waiting. Background traffic is simulated so queues behave like a shared fleet;
        your own requests are outlined in blue. Drag Demand to load a zone and watch routing move away from it.
        Sparklines are the last 72 h of live grid readings stored by the hourly sampler ({history?.rows ?? 0} rows in{" "}
        <code>{history?.path ?? "data/carbon/history.csv"}</code>
        {live?.sampler.last_fetch ? `, last fetch ${new Date(live.sampler.last_fetch * 1000).toLocaleTimeString()}` : ""}).
        * = synthetic fallback, not stored.
      </div>
    </div>
  );
}

/** Compact live queues for the floating panel on the map: one line per node, grouped by zone. */
export function QueueList({ topo, live, highlight, onHighlight }: {
  topo: Topology; live: LiveState | null; highlight: string | null; onHighlight: (n: string | null) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {ZONE_ORDER.map((z) => {
        const g = live?.grid[z];
        return (
          <div key={z}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 3 }}>
              <span style={{ fontWeight: 600 }}>{topo.zones[z].name} <span style={faint}>{z}</span></span>
              {g && <span style={{ ...muted, fontVariantNumeric: "tabular-nums" }}>
                <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 2, background: intensityColor(g.carbon_intensity), marginRight: 4 }} />
                {g.carbon_intensity.toFixed(0)} g/kWh{g.source === "synthetic" ? " *" : ""}
              </span>}
            </div>
            {topo.nodes.filter((n) => n.zone === z).map((n) => {
              const l = live?.nodes[n.id];
              return (
                <div key={n.id} onMouseEnter={() => onHighlight(n.id)} onMouseLeave={() => onHighlight(null)}
                  style={{ display: "grid", gridTemplateColumns: "44px 1fr auto", alignItems: "center", gap: 6, padding: "2px 4px", borderRadius: "var(--radius-2)",
                    background: highlight === n.id ? "var(--color-nav-active-bg)" : undefined, cursor: "default" }}>
                  <span className="ef-mono" style={{ fontSize: 11 }}>{n.id}</span>
                  <Slots servers={n.servers} busy={l?.busy ?? 0} queued={l?.queued ?? 0} level={loadLevel(l)} demo={l?.demo_in_flight ?? 0} />
                  <span className="ef-mono" style={{ fontSize: 10.5, ...faint }}>{l ? `${l.busy}/${n.servers}${l.queued ? ` +${l.queued}` : ""}` : "—"}</span>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

function Spark({ points }: { points: { t: string; g: number }[] }) {
  if (points.length < 2) {
    return <div style={{ fontSize: 10, ...faint, marginTop: 3 }}>{points.length ? "1 hourly sample stored" : "no history yet"}</div>;
  }
  const W = 140, H = 22;
  const gs = points.map((p) => p.g);
  const lo = Math.min(...gs), hi = Math.max(...gs);
  const xy = points.map((p, i) => `${((i / (points.length - 1)) * W).toFixed(1)},${(H - 2 - ((p.g - lo) / (hi - lo || 1)) * (H - 4)).toFixed(1)}`);
  return (
    <svg width={W} height={H} style={{ display: "block", marginTop: 3 }} role="img" aria-label={`${points.length} hourly readings`}>
      <polyline points={xy.join(" ")} fill="none" stroke="var(--color-fg-muted)" strokeWidth={1.25} />
      <title>{`${points.length} readings · ${lo.toFixed(0)}–${hi.toFixed(0)} g/kWh`}</title>
    </svg>
  );
}

function Slots({ servers, busy, queued, level, demo }: { servers: number; busy: number; queued: number; level: ReturnType<typeof loadLevel>; demo: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 3, marginTop: 4, height: 12, flexWrap: "nowrap" }}>
      {Array.from({ length: servers }, (_, i) => (
        <span key={i} style={{
          width: 10, height: 10, borderRadius: 2, background: i < busy ? LOAD_COLOR[level] : "transparent",
          border: `1.5px solid ${i < busy ? LOAD_COLOR[level] : "var(--color-border)"}`,
          outline: i < demo ? "1.5px solid var(--color-blue)" : undefined, outlineOffset: 1,
        }} />
      ))}
      {queued > 0 && <span style={{ width: 1, height: 10, background: "var(--color-border)", margin: "0 2px" }} />}
      {Array.from({ length: Math.min(queued, 8) }, (_, i) => (
        <span key={`q${i}`} style={{ width: 5, height: 5, borderRadius: 999, background: "var(--color-status-red)" }} />
      ))}
      {queued > 8 && <span style={{ fontSize: 10, color: "var(--color-status-red)" }}>+{queued - 8}</span>}
    </div>
  );
}

/* ───────────── Formulas: the active policy, with this request's numbers in it ───────────── */

export function FormulaPanel({ d, r, topo, policy, debts }: { d?: Decision; r?: Receipt; topo: Topology; policy: Policy; debts?: Debts }) {
  const row = d?.routes.find((x) => x.node === (d.action === "route" ? d.region : d.baseline_region));
  const node = row && topo.nodes.find((n) => n.id === row.node);
  const joint = (d?.policy ?? policy) === "joint";
  const D = d?.debts ?? debts;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, fontSize: 13, lineHeight: 1.6 }}>
      <Block title="1 · Expected time to first token, per node">
        <Eq>TTFT = RTT(you → node) + queue wait + prefill</Eq>
        <Eq>RTT = 4 ms + 2 × distance × 1.5 ⁄ (200 km/ms)</Eq>
        <Eq>queue wait = max(0, in system − servers + 1) × mean service ⁄ servers</Eq>
        {row && <Sub>{row.node}: {fmtMs(row.rtt_ms)} + {fmtMs(Math.max(0, row.wait_ms))} + {fmtMs(row.prefill_ms)} = <b>{fmtMs(row.ttft_ms)}</b> ({row.in_system} in system, {row.servers} servers)</Sub>}
      </Block>
      <Block title="2 · Carbon per answer">
        <Eq>energy (kWh) = (tokens in × 0.15 J + tokens out × 2.0 J) × PUE ⁄ 3.6 × 10⁶</Eq>
        <Eq>CO₂ (g) = energy × grid intensity of the node's zone</Eq>
        {r && node && d?.action === "route" && <Sub>{r.node}: ({r.tokens_in} × 0.15 + {r.tokens_out} × 2.0) × {node.pue} ⁄ 3.6×10⁶ × {r.carbon_intensity.toFixed(0)} = <b>{fmtG(r.carbon_g)}</b></Sub>}
        {r && d?.action !== "route" && <Sub>Cache hit: one lookup (~1 J){r.jev_called ? " + Jev call (0.01 g, assumed)" : ""} = <b>{fmtG(r.carbon_g)}</b></Sub>}
      </Block>
      {joint ? (
        <Block title="3 · Joint policy (phase 4, active)">
          <Eq>score(a) = V·(CO₂ ⁄ C̄ + w·cost ⁄ $̄) + Q·(1 − p)·[a is a reuse] + Z·(TTFT ⁄ SLO)</Eq>
          <Eq>lowest score wins among: the best cached answer (p ≥ {d?.rules.p_min ?? D?.p_min ?? 0.5}) and every node meeting the SLO</Eq>
          <Eq>after serving: Q ← max(Q + (1 − p)·hit − ε, 0)   Z ← max(Z + TTFT ⁄ SLO − 1, 0)</Eq>
          {D && <Sub>V = {D.V}, w = {D.cost_weight}, C̄ = {D.carbon_ref_g} g and $̄ = ${D.usd_ref} (latency-only's per-request means, so 1.0 ≈ "as bad as fastest-only"),
            ε = {D.epsilon}, SLO = {D.slo_ms} ms. Debts {d ? "before this request" : "now"}: Q = <b>{D.Q.toFixed(3)}</b>, Z = <b>{D.Z.toFixed(3)}</b>.
            {d && <> {d.reason}.</>}</Sub>}
          <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>
            Why it adapts: reuse wins when Q·(1 − p) is smaller than V × the CO₂ it saves. A dirtier grid saves more, so lower-p reuses are accepted;
            each risky reuse raises Q, which makes the next one harder, holding the share of wrong reuses near ε. Slow answers raise Z,
            which pushes routing toward faster nodes. The p ≥ {d?.rules.p_min ?? D?.p_min ?? 0.5} floor is a demo safety rule, not part of the formula.
          </div>
        </Block>
      ) : (
        <Block title="3 · Rules policy (jev_fixed baseline)">
          <Eq>cosine ≥ {d?.rules.grey_hi ?? 0.95} → reuse · grey zone → reuse if Jev p ≥ τ = {d?.rules.tau ?? 0.8} · else miss</Eq>
          <Eq>miss → node = argmin CO₂ subject to TTFT ≤ {topo.slo_ms} ms; if none qualifies, the fastest node</Eq>
          {d && <Sub>{d.reason}.</Sub>}
        </Block>
      )}
      <div style={{ fontSize: 11, ...faint }}>Energy per token, PUE and node capacity are modelled. Grid intensity is Electricity Maps' published estimate (* = synthetic fallback).</div>
    </div>
  );
}

const Block = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section><div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{title}</div>{children}</section>
);
const Eq = ({ children }: { children: React.ReactNode }) => <div className="ef-mono" style={{ color: "var(--color-fg)" }}>{children}</div>;
const Sub = ({ children }: { children: React.ReactNode }) => (
  <div style={{ marginTop: 4, padding: "6px 10px", borderRadius: "var(--radius-3)", background: "var(--color-bg-soft)", fontSize: 12, color: "var(--color-fg)" }}>{children}</div>
);
