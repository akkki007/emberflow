import { useState } from "react";
import { ChevronDown, Leaf, Zap } from "lucide-react";

import type { Admission, Decision, Receipt } from "@/lib/chat";
import { REGION_COLOR } from "@/lib/api";

const fmtG = (g: number) => (g >= 1 ? `${g.toFixed(2)} g` : `${(g * 1000).toFixed(g * 1000 >= 10 ? 0 : 1)} mg`);
const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms.toFixed(0)} ms`);

export function DecisionPill({ d, streaming }: { d?: Decision; streaming?: boolean }) {
  if (!d) {
    return <Pill tone="gray">{streaming ? "Checking semantic cache…" : "—"}</Pill>;
  }
  if (d.action === "cache") return <Pill tone="green">⚡ Served from cache · cosine {d.cosine?.toFixed(2)}</Pill>;
  if (d.action === "jev_cache") return <Pill tone="green">⚡ Cache hit verified by Jev · p {d.jev_p?.toFixed(2)}</Pill>;
  return (
    <Pill tone="blue">
      <span style={{ width: 8, height: 8, borderRadius: 2, background: REGION_COLOR[d.region ?? ""] }} />
      Routed to {d.region}
      {d.jev_called && d.jev_p != null ? ` · Jev rejected cached answer (p ${d.jev_p.toFixed(2)})` : ""}
    </Pill>
  );
}

function Pill({ tone, children }: { tone: "gray" | "green" | "blue"; children: React.ReactNode }) {
  const c = { gray: "gray", green: "green", blue: "blue" }[tone];
  return (
    <span className="ob-pill" style={{ color: `var(--color-status-${c})`, background: `var(--color-status-${c}-bg)` }}>
      {children}
    </span>
  );
}

function Metric({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 11, color: "var(--color-fg-faint)", marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 600, color: "var(--color-fg)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {hint && <div style={{ fontSize: 11, color: "var(--color-fg-muted)", marginTop: 1 }}>{hint}</div>}
    </div>
  );
}

export function EcoReceipt({ r, admission, decision }: { r: Receipt; admission?: Admission; decision?: Decision }) {
  const [open, setOpen] = useState(false);
  const hit = r.action !== "route";
  const saved = r.saved_g;
  return (
    <div className="ob-card-flat" style={{ marginTop: 10, padding: "14px 16px", background: "var(--color-bg-soft)" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--color-fg)" }}>
          <Leaf size={14} strokeWidth={2} style={{ color: "var(--color-status-green)" }} />
          Eco receipt
        </div>
        <span
          className="ob-pill"
          style={saved > 0
            ? { color: "var(--color-status-green)", background: "var(--color-status-green-bg)" }
            : { color: "var(--color-status-gray)", background: "var(--color-status-gray-bg)" }}
        >
          {saved > 0 ? `${fmtG(saved)} CO₂ saved vs latency-only (${r.baseline_region})` : `No saving vs latency-only (${r.baseline_region})`}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(118px, 1fr))", gap: "12px 16px" }}>
        <Metric
          label="Served by"
          value={
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: hit ? REGION_COLOR.cache : REGION_COLOR[r.region] }} />
              {hit ? "Cache (Edge)" : r.region}
            </span>
          }
          hint={`zone ${r.zone}`}
        />
        <Metric
          label="Grid intensity"
          value={`${r.carbon_intensity.toFixed(0)} g/kWh`}
          hint={r.grid_source === "electricitymaps" ? "live · Electricity Maps" : "synthetic (no live data)"}
        />
        <Metric label="Renewable" value={r.renewable_pct == null ? "—" : `${r.renewable_pct.toFixed(0)}%`}
          hint={r.fossil_free_pct == null ? undefined : `${r.fossil_free_pct.toFixed(0)}% fossil-free`} />
        <Metric label="CO₂ this reply" value={fmtG(r.carbon_g)} hint="estimated" />
        <Metric label="Energy" value={r.energy_wh < 0.01 ? `${(r.energy_wh * 1000).toFixed(2)} mWh` : `${r.energy_wh.toFixed(2)} Wh`} hint="modelled from tokens" />
        <Metric label="First token" value={fmtMs(r.ttft_ms)} hint={`total ${fmtMs(r.total_ms)}`} />
        <Metric label="Cost" value={`$${r.cost_usd.toFixed(r.cost_usd < 0.001 ? 5 : 4)}`} hint={hit ? "Jev only" : r.model} />
        <Metric label="Tokens" value={`${r.tokens_in} → ${r.tokens_out}`} hint="in → out" />
      </div>

      {admission && (
        <div style={{ marginTop: 12, fontSize: 12, color: "var(--color-fg-muted)", display: "flex", alignItems: "center", gap: 6 }}>
          <Zap size={12} strokeWidth={2} />
          {admission.admitted
            ? "Added to the semantic cache: the next similar question can be answered without the LLM."
            : `Not cached (${Object.entries(admission.flags).filter(([, p]) => p >= 0.5).map(([k, p]) => `${k.replace("_", "-")} ${p.toFixed(2)}`).join(", ")}).`}
        </div>
      )}

      {decision && decision.candidates.length > 0 && (
        <>
          <button type="button" onClick={() => setOpen(!open)} className="ob-btn ob-btn-ghost"
            style={{ height: 26, padding: "0 6px", marginTop: 8, fontSize: 12, color: "var(--color-fg-muted)" }}>
            <ChevronDown size={14} style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform 120ms" }} />
            Closest cached questions
          </button>
          {open && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, marginTop: 4 }}>
              <tbody>
                {decision.candidates.map((c) => (
                  <tr key={c.prompt} style={{ borderTop: "1px solid var(--color-border-hairline)" }}>
                    <td style={{ padding: "6px 0", color: "var(--color-fg)" }}>{c.prompt}</td>
                    <td style={{ padding: "6px 0 6px 12px", textAlign: "right", color: "var(--color-fg-muted)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                      cos {c.cosine.toFixed(2)}{c.jev_p != null ? ` · Jev ${c.jev_p.toFixed(2)}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
