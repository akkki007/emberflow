import { FormulaPanel } from "@/components/india/panels";
import { KV, LiveHead, PanelTitle, RequestSelect } from "@/components/live/live-shell";
import { useInspected, useLiveCtx } from "@/lib/live-context";

/** Live system · 05: the cost model and decision rule, with the inspected request's numbers substituted in. */
export function ModelPage() {
  const { topo, live, policy, status } = useLiveCtx();
  const { sel, d } = useInspected();
  if (!topo) return null;
  const D = d?.debts ?? live?.debts;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <LiveHead step="05" title="Cost model"
        description="How each option's latency, energy and carbon are estimated, and the rule that picks one. Select an answer to see its own numbers substituted into every formula."
        actions={<RequestSelect />} />
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(260px, 320px)", gap: 16, alignItems: "start" }}>
        <div className="ob-card-flat" style={{ padding: 16 }}>
          <FormulaPanel d={d} r={sel?.receipt} topo={topo} policy={policy} debts={live?.debts} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="ob-card-flat" style={{ padding: 14 }}>
            <PanelTitle title="Policy constants" hint={(d?.policy ?? policy) === "joint" ? "joint (active)" : "rules (active)"} />
            {D ? <KV rows={[
              ["V (carbon weight)", D.V], ["ε (false-hit budget)", D.epsilon], ["SLO", `${D.slo_ms} ms`],
              ["w (cost weight)", D.cost_weight], ["C̄ (carbon ref.)", `${D.carbon_ref_g} g`], ["$̄ (cost ref.)", `$${D.usd_ref}`],
              ["p floor", D.p_min], ["Q (false-hit debt)", D.Q.toFixed(3)], ["Z (latency debt)", D.Z.toFixed(3)],
            ]} /> : <span style={{ fontSize: 12, color: "var(--color-fg-muted)" }}>Connecting…</span>}
          </div>
          <div className="ob-card-flat" style={{ padding: 14 }}>
            <PanelTitle title="Cache thresholds" />
            <KV rows={[
              ["Auto-hit cosine", `≥ ${d?.rules.grey_hi ?? 0.95}`], ["Grey zone", `${d?.rules.grey_lo ?? 0.7} – ${d?.rules.grey_hi ?? 0.95}`],
              ["Rules τ (Jev p)", d?.rules.tau ?? 0.8], ["Verifier", status?.jev_model ?? "jev"], ["Answer model", status?.llm_model ?? "—"],
            ]} />
          </div>
          <div className="ob-card-flat" style={{ padding: 14 }}>
            <PanelTitle title="Data provenance" />
            <KV rows={[
              ["Grid intensity", status?.grid_key ? "Electricity Maps estimate" : "synthetic fallback *"],
              ["Energy per token", "modelled"], ["PUE, capacity", "modelled"], ["Queues", "simulated M/G/c"],
              ["Network RTT", "distance model"],
            ]} />
          </div>
        </div>
      </div>
    </div>
  );
}
