import { Link } from "react-router-dom";

import { DecisionPill } from "@/components/chat/eco-receipt";
import { IndiaMap } from "@/components/india/india-map";
import { QueueList } from "@/components/india/panels";
import { Floating } from "@/components/live/floating";
import { KV, LiveHead, RequestSelect } from "@/components/live/live-shell";
import { ZONE_ORDER, fmtG, fmtMs, intensityColor } from "@/lib/india";
import { useInspected, useLiveCtx } from "@/lib/live-context";

/** Live system · 02: the India fleet at full size, with queues, grid and the current path floating over it. */
export function MapPage() {
  const { topo, live, offline, highlight, setHighlight } = useLiveCtx();
  const { sel, d, path, routeRows } = useInspected();
  if (!topo) return null;

  const target = path ? routeRows.find((r) => r.node === path.node) : undefined;
  const node = path ? topo.nodes.find((n) => n.id === path.node) : undefined;
  const totalServers = topo.nodes.reduce((s, n) => s + n.servers, 0);
  const busy = live ? Object.values(live.nodes).reduce((s, n) => s + n.busy, 0) : 0;
  const queued = live ? Object.values(live.nodes).reduce((s, n) => s + n.queued, 0) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <LiveHead step="02" title="Network map"
        description={<>15 inference nodes across India's five Electricity Maps zones. States are shaded by their zone's grid carbon intensity;
          node rings show load; the line is the path of the request being inspected. Panels can be dragged or collapsed.</>}
        actions={<RequestSelect />} />

      <div className="ob-card-flat" style={{ position: "relative", height: "max(640px, calc(100vh - 150px))", flexShrink: 0, padding: "14px 326px 10px 316px", overflow: "hidden" }}>
        <IndiaMap topo={topo} live={live} path={path} highlight={highlight} onHighlight={setHighlight} fit="height" />

        <Floating title="Zone grid" hint={offline ? "offline" : "live"} at={{ top: 12, left: 12 }} width={290}>
          <table className="ef-table" style={{ fontSize: 11.5 }}>
            <thead><tr><th>Zone</th><th>gCO₂/kWh</th><th>Renew.</th><th>Free</th></tr></thead>
            <tbody>
              {ZONE_ORDER.map((z) => {
                const g = live?.grid[z];
                const nodes = topo.nodes.filter((n) => n.zone === z);
                const free = nodes.filter((n) => { const l = live?.nodes[n.id]; return !l || l.busy < l.servers; }).length;
                return (
                  <tr key={z}>
                    <td><span className="ef-mono" style={{ fontSize: 11 }}>{z}</span> <span style={{ color: "var(--color-fg-faint)" }}>{topo.zones[z].name}</span></td>
                    <td>{g ? <><span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 2, background: intensityColor(g.carbon_intensity), marginRight: 4 }} />
                      {g.carbon_intensity.toFixed(0)}{g.source === "synthetic" ? "*" : ""}</> : "—"}</td>
                    <td>{g?.renewable_pct != null ? `${g.renewable_pct.toFixed(0)}%` : "—"}</td>
                    <td>{free}/{nodes.length}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div style={{ fontSize: 10.5, color: "var(--color-fg-faint)", marginTop: 6, lineHeight: 1.45 }}>
            Electricity Maps published estimates; * = synthetic fallback (no token).
          </div>
        </Floating>

        <Floating title={d ? "Request path" : "Preview path"} hint={d ? "selected answer" : "next new question"} at={{ bottom: 64, left: 12 }} width={290}>
          {d ? <div style={{ marginBottom: 8 }}><DecisionPill d={d} streaming={sel?.streaming} /></div>
            : <div style={{ fontSize: 12, color: "var(--color-fg-muted)", marginBottom: 8, lineHeight: 1.5 }}>Dashed line: where a cache miss from {live?.user.city ?? "you"} would go now.</div>}
          {live && node && (
            <KV rows={[
              ["From", `${live.user.city} (${live.user.zone})`],
              [path?.kind === "cache" ? "Served at edge" : "To node", `${node.id} · ${node.city}`],
              ["Node zone", node.zone],
              ...(path?.kind === "cache" && d?.hit_est ? [
                ["First token", fmtMs(d.hit_est.ttft_ms)], ["CO₂", fmtG(d.hit_est.carbon_g)],
              ] as [string, string][] : target ? [
                ["RTT", fmtMs(target.rtt_ms)], ["Queue wait", fmtMs(Math.max(0, target.wait_ms))], ["Prefill", fmtMs(target.prefill_ms)],
                ["First token", fmtMs(target.ttft_ms)], ["CO₂ est.", fmtG(target.carbon_g)], ["Grid", `${target.intensity.toFixed(0)} g/kWh`],
              ] as [string, string][] : []),
            ]} />
          )}
          <Link to="/routes" style={{ display: "inline-block", fontSize: 11.5, color: "var(--color-blue)", marginTop: 8 }}>Why this node? Route scoring →</Link>
        </Floating>

        <Floating title="Live queues" hint={`${busy}/${totalServers} busy · ${queued} waiting`} at={{ top: 12, right: 12 }} width={300} maxHeight="calc(100% - 24px)">
          <QueueList topo={topo} live={live} highlight={highlight} onHighlight={setHighlight} />
          <div style={{ fontSize: 10.5, color: "var(--color-fg-faint)", marginTop: 8, lineHeight: 1.45 }}>
            Squares = servers (filled = busy), dots = waiting requests, blue outline = your requests.
            Background load is simulated; change demand on <Link to="/fleet" style={{ color: "var(--color-blue)" }}>Fleet &amp; queues</Link>.
          </div>
        </Floating>
      </div>
    </div>
  );
}
