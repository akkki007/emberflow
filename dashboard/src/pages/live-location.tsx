import { Crosshair } from "lucide-react";
import { Link } from "react-router-dom";

import { KV, LiveHead, PanelTitle } from "@/components/live/live-shell";
import { ZONE_ORDER, fmtMs, intensityColor } from "@/lib/india";
import { useLiveCtx } from "@/lib/live-context";

/** Live system · 06: where requests come from. Sets the grid zone, cache edge and network delay to every node. */
export function LocationPage() {
  const { topo, live, loc, pickCity, detect, geoBusy, geoErr } = useLiveCtx();
  if (!topo) return null;
  const rtts = live ? [...live.preview.routes].sort((a, b) => a.rtt_ms - b.rtt_ms) : [];
  const maxRtt = Math.max(1, ...rtts.map((r) => r.rtt_ms));
  const user = live?.user;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <LiveHead step={loc ? "06" : "start here"} title={loc ? "Location" : "Where are you asking from?"}
        description="Your city sets your grid zone, your nearest cache edge and the network round trip to each node. It is only used for routing and can be changed any time." />

      {!loc && (
        <div className="ob-card-flat" style={{ padding: "10px 14px", fontSize: 13, background: "var(--color-status-blue-bg)", border: "none" }}>
          Pick a city (or detect it) to open the live system.
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: loc ? "minmax(0, 1fr) minmax(300px, 380px)" : "1fr", gap: 16, alignItems: "start" }}>
        <div className="ob-card-flat" style={{ padding: 16 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 18, flexWrap: "wrap" }}>
            <button type="button" className="ob-btn ob-btn-primary" onClick={detect} disabled={geoBusy} style={{ height: 32 }}>
              <Crosshair size={14} /> {geoBusy ? "Locating…" : "Detect my location"}
            </button>
            <span style={{ fontSize: 12, color: geoErr ? "var(--color-status-red)" : "var(--color-fg-faint)", maxWidth: 440, lineHeight: 1.45 }}>
              {geoErr ?? "Looks up your IP with ipapi.co, once, only when you click. City-level at best: ISPs often resolve to a hub city."}
            </span>
          </div>
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--color-fg-muted)", marginBottom: 10 }}>Or pick your city</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 18 }}>
            {ZONE_ORDER.map((z) => {
              const g = live?.grid[z];
              return (
                <div key={z}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 }}>
                    {g && <span style={{ width: 8, height: 8, borderRadius: 2, background: intensityColor(g.carbon_intensity) }} />}
                    {topo.zones[z].name} <span style={{ color: "var(--color-fg-faint)", fontWeight: 400 }}>{z}</span>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {topo.cities.filter((c) => c.zone === z).map((c) => {
                      const on = loc?.city === c.city;
                      return (
                        <button key={c.city} type="button" className={`ob-btn ${on ? "ob-btn-primary" : "ob-btn-secondary"}`} onClick={() => pickCity(c.city)}
                          title={c.state} aria-pressed={on} style={{ height: 28, padding: "0 10px", fontSize: 13, fontWeight: on ? 500 : 400 }}>
                          {c.city}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          {loc && <div style={{ marginTop: 18, fontSize: 12 }}><Link to="/chat" style={{ color: "var(--color-blue)" }}>Continue to the chat console →</Link></div>}
        </div>

        {loc && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="ob-card-flat" style={{ padding: 14 }}>
              <PanelTitle title="Resolved location" hint={user?.source === "geoip" ? "by IP" : user?.source === "default" ? "default" : "picked"} />
              {user ? <KV rows={[
                ["City", `${user.city}, ${user.state}`], ["Coordinates", `${user.lat.toFixed(3)}, ${user.lon.toFixed(3)}`],
                ["Grid zone", `${user.zone} (${topo.zones[user.zone].name})`],
                ["Zone intensity", live ? `${live.grid[user.zone].carbon_intensity.toFixed(0)} g/kWh${live.grid[user.zone].source === "synthetic" ? " *" : ""}` : "—"],
                ["Cache edge", user.edge],
              ]} /> : <span style={{ fontSize: 12, color: "var(--color-fg-muted)" }}>Resolving…</span>}
            </div>
            <div className="ob-card-flat" style={{ padding: 14 }}>
              <PanelTitle title="Round trip to each node" hint="RTT = 4 ms + 2·d·1.5 / 200 km/ms" />
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {rtts.map((r) => (
                  <div key={r.node} style={{ display: "grid", gridTemplateColumns: "48px 1fr 52px", alignItems: "center", gap: 8, fontSize: 11.5 }}>
                    <span className="ef-mono" style={{ fontSize: 11 }}>{r.node}</span>
                    <span style={{ height: 6, borderRadius: 3, background: "var(--color-nav-active-bg)", position: "relative" }}>
                      <span style={{ position: "absolute", inset: 0, width: `${(r.rtt_ms / maxRtt) * 100}%`, borderRadius: 3, background: r.node === user?.edge ? "var(--color-blue)" : "var(--color-fg-faint)" }} />
                    </span>
                    <span style={{ textAlign: "right", fontVariantNumeric: "tabular-nums", color: "var(--color-fg-muted)" }}>{fmtMs(r.rtt_ms)}</span>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: 10.5, color: "var(--color-fg-faint)", marginTop: 8 }}>Blue: your cache edge (nearest node). Distance is great-circle; 1.5 is the fibre-path factor.</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
