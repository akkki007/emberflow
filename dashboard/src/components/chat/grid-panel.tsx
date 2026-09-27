import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { REGION_COLOR } from "@/lib/api";
import type { GridNode } from "@/lib/chat";

type GridResponse = { nodes: Record<string, GridNode>; rtt_ms: Record<string, number> };

const MAX = 800; // g/kWh at the end of the bar

export function GridPanel() {
  const [g, setG] = useState<GridResponse | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () =>
    fetch("/api/grid")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: GridResponse) => { setG(d); setErr(null); })
      .catch((e: Error) => setErr(e.message));

  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, []);

  const nodes = g ? Object.values(g.nodes) : [];
  const live = nodes.some((n) => n.source === "electricitymaps");
  return (
    <div className="ob-card-flat" style={{ padding: "16px 16px 14px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Grid right now</div>
        <button type="button" className="ob-btn ob-btn-ghost" onClick={load} aria-label="Refresh grid" style={{ width: 26, height: 26, padding: 0 }}>
          <RefreshCw size={13} />
        </button>
      </div>
      {err && <div style={{ fontSize: 12, color: "var(--color-status-red)" }}>Backend unreachable ({err}). Is uvicorn running?</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {nodes.map((n) => (
          <div key={n.node}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: REGION_COLOR[n.node] }} />
                {n.node}
                <span style={{ color: "var(--color-fg-faint)", fontWeight: 400 }}>{n.zone} · {g?.rtt_ms[n.node]} ms</span>
              </span>
              <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{n.carbon_intensity.toFixed(0)}</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: "var(--color-nav-active-bg)", overflow: "hidden" }}>
              <div style={{ width: `${Math.min(100, (n.carbon_intensity / MAX) * 100)}%`, height: "100%", borderRadius: 3, background: REGION_COLOR[n.node] }} />
            </div>
            <div style={{ fontSize: 11, color: "var(--color-fg-muted)", marginTop: 3 }}>
              {n.renewable_pct == null ? "renewable —" : `${n.renewable_pct.toFixed(0)}% renewable`}
              {n.fossil_free_pct == null ? "" : ` · ${n.fossil_free_pct.toFixed(0)}% fossil-free`}
            </div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11, color: "var(--color-fg-faint)", marginTop: 12, lineHeight: 1.45 }}>
        gCO₂eq/kWh. {live ? "Live from Electricity Maps, refreshed every 5 min." : "Synthetic: add ELECTRICITYMAPS_TOKEN to .env for live data."}
      </div>
    </div>
  );
}
