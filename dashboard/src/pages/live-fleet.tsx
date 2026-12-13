import { FleetPanel } from "@/components/india/panels";
import { LiveHead, PanelTitle } from "@/components/live/live-shell";
import { ZONE_ORDER, setSurge } from "@/lib/india";
import { useLiveCtx } from "@/lib/live-context";

/** Live system · 04: servers and queues per node, simulated demand per zone, grid history. */
export function FleetPage() {
  const { topo, live, history, highlight, setHighlight } = useLiveCtx();
  if (!topo) return null;
  const servers = topo.nodes.reduce((s, n) => s + n.servers, 0);
  const loads = live ? Object.values(live.nodes) : [];
  const busy = loads.reduce((s, n) => s + n.busy, 0);
  const queued = loads.reduce((s, n) => s + n.queued, 0);
  const mine = loads.reduce((s, n) => s + n.demo_in_flight, 0);
  const surged = live ? ZONE_ORDER.filter((z) => (live.surge[z] ?? 1) !== 1) : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <LiveHead step="04" title="Fleet & queues"
        description="Each node is an M/G/c queue: c servers, simulated background arrivals, and your own requests on top. Raise a zone's demand to fill its queues and watch the router move away from it on the map and in the score table."
        actions={surged.length > 0 && (
          <button type="button" className="ob-btn ob-btn-secondary" style={{ height: 28, fontSize: 12 }}
            onClick={() => surged.forEach((z) => setSurge(z, 1))}>Reset demand to ×1</button>
        )} />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        <Stat label="Servers busy" value={`${busy} / ${servers}`} hint={`${servers ? ((busy / servers) * 100).toFixed(0) : 0}% utilisation`} />
        <Stat label="Requests waiting" value={`${queued}`} hint="across all 15 nodes" />
        <Stat label="Your requests in flight" value={`${mine}`} hint="outlined in blue below" />
        <Stat label="Zones under surge" value={surged.length ? surged.join(", ") : "none"} hint="demand multiplier ≠ ×1" />
      </div>

      <div className="ob-card-flat" style={{ padding: 14 }}>
        <PanelTitle title="Live queues by zone" hint="updates every 1.5 s" />
        <FleetPanel topo={topo} live={live} history={history} highlight={highlight} onHighlight={setHighlight} />
      </div>

      <div className="ob-card-flat" style={{ padding: 14 }}>
        <PanelTitle title="Node specification" hint="modelled capacity, not measured hardware" />
        <table className="ef-table">
          <thead><tr><th>Node</th><th>City</th><th>Zone</th><th>Lat, lon</th><th>Servers (c)</th><th>Decode tok/s</th><th>PUE</th><th>In system</th></tr></thead>
          <tbody>
            {topo.nodes.map((n) => (
              <tr key={n.id} onMouseEnter={() => setHighlight(n.id)} onMouseLeave={() => setHighlight(null)}
                style={{ background: highlight === n.id ? "var(--color-nav-active-bg)" : undefined }}>
                <td className="ef-mono">{n.id}</td>
                <td>{n.city}</td>
                <td>{n.zone}</td>
                <td>{n.lat.toFixed(2)}, {n.lon.toFixed(2)}</td>
                <td>{n.servers}</td>
                <td>{n.decode_tok_s}</td>
                <td>{n.pue.toFixed(2)}</td>
                <td>{live?.nodes[n.id]?.in_system ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="ob-card-flat" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11.5, color: "var(--color-fg-muted)", marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600, fontFamily: "var(--font-display)", color: "var(--color-fg-display)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
      {hint && <div style={{ fontSize: 11.5, color: "var(--color-fg-faint)", marginTop: 2 }}>{hint}</div>}
    </div>
  );
}
