import { useMemo, useState } from "react";
import { geoMercator, geoPath } from "d3-geo";
import type { FeatureCollection, MultiPolygon } from "geojson";

import india from "@/assets/india.json";
import {
  INTENSITY_STOPS, LOAD_COLOR, ZONE_ORDER, fmtMs, intensityColor, loadLevel,
  type LiveState, type Topology, type ZoneId,
} from "@/lib/india";

type StateProps = { state: string; zone: ZoneId };
const GEO = india as unknown as FeatureCollection<MultiPolygon, StateProps>;

const W = 560;
const H = 620;

// Label anchors sit in empty parts of each zone so they never cover a node.
const LABEL_AT: Record<ZoneId, [number, number]> = {
  "IN-NO": [72.6, 28.3],
  "IN-WE": [76.6, 22.3],
  "IN-SO": [77.4, 15.4],
  "IN-EA": [84.6, 22.4],
  "IN-NE": [94.2, 27.6],
};
// Nodes closer than a few pixels get nudged apart (screen px).
const NUDGE: Record<string, [number, number]> = { "no-2": [9, 5], "ne-2": [8, 4] };

export type MapPath = { node: string; kind: "route" | "cache" | "preview"; pending?: boolean };

export function IndiaMap({
  topo, live, path, highlight, onHighlight, fit = "width", legend = true,
}: {
  topo: Topology;
  live: LiveState | null;
  path: MapPath | null;
  highlight: string | null;
  onHighlight: (node: string | null) => void;
  /** "width": scale to the container's width. "height": fill a tall container, keeping the aspect ratio. */
  fit?: "width" | "height";
  legend?: boolean;
}) {
  const [hoverZone, setHoverZone] = useState<ZoneId | null>(null);
  const { project, d } = useMemo(() => {
    const projection = geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], GEO);
    return { project: (lon: number, lat: number) => projection([lon, lat]) as [number, number], d: geoPath(projection) };
  }, []);

  const user = live?.user;
  const nodePos = (id: string) => {
    const n = topo.nodes.find((x) => x.id === id)!;
    const [x, y] = project(n.lon, n.lat);
    const [dx, dy] = NUDGE[id] ?? [0, 0];
    return [x + dx, y + dy] as [number, number];
  };
  const hovered = highlight ? topo.nodes.find((n) => n.id === highlight) : null;
  const previewRow = live && hovered ? live.preview.routes.find((r) => r.node === hovered.id) : null;

  const tall = fit === "height";
  return (
    <div style={tall ? { height: "100%", display: "flex", flexDirection: "column" } : undefined}>
    <div style={tall ? { flex: 1, minHeight: 0, display: "flex", justifyContent: "center", alignItems: "center", containerType: "size" } : undefined}>
    <div style={tall ? { position: "relative", width: `min(100cqw, calc(100cqh * ${W} / ${H}))`, aspectRatio: `${W} / ${H}` } : { position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: tall ? "100%" : "auto", display: "block" }} role="img"
        aria-label="Map of India's five grid zones with inference nodes">
        <g>
          {GEO.features.map((f) => {
            const z = f.properties.zone;
            const g = live?.grid[z]?.carbon_intensity;
            const dim = hoverZone && hoverZone !== z;
            return (
              <path key={f.properties.state} d={d(f) ?? ""} className="ef-state"
                fill={g == null ? "var(--color-nav-active-bg)" : intensityColor(g, 0.42)}
                stroke="var(--color-bg)" strokeWidth={0.7} opacity={dim ? 0.45 : 1}
                onMouseEnter={() => setHoverZone(z)} onMouseLeave={() => setHoverZone(null)}>
                <title>{`${f.properties.state} · ${z}`}</title>
              </path>
            );
          })}
        </g>

        {ZONE_ORDER.map((z) => {
          const [x, y] = project(...LABEL_AT[z]);
          const g = live?.grid[z];
          return (
            <g key={z} transform={`translate(${x},${y})`} pointerEvents="none">
              <text textAnchor="middle" style={{ fontSize: 10.5, fontWeight: 600, fill: "var(--color-fg)", letterSpacing: "0.04em" }}>
                {topo.zones[z].name.toUpperCase()}
              </text>
              <text y={14} textAnchor="middle" style={{ fontSize: 11, fill: "var(--color-fg-muted)", fontVariantNumeric: "tabular-nums" }}>
                {g ? `${g.carbon_intensity.toFixed(0)} g/kWh${g.source === "synthetic" ? " *" : ""}` : z}
              </text>
            </g>
          );
        })}

        {user && path && <RoutePath from={project(user.lon, user.lat)} to={nodePos(path.node)} path={path} />}

        {topo.nodes.map((n) => {
          const [x, y] = nodePos(n.id);
          const load = live?.nodes[n.id];
          const level = loadLevel(load);
          const active = path?.node === n.id && path.kind !== "preview";
          const hl = highlight === n.id;
          return (
            <g key={n.id} className="ef-node" transform={`translate(${x},${y})`}
              onMouseEnter={() => onHighlight(n.id)} onMouseLeave={() => onHighlight(null)}>
              {active && <circle className="ef-ping" r={6} fill="none" stroke="var(--color-fg)" strokeWidth={1.5} />}
              <circle r={hl || active ? 7 : 5.5} fill="var(--color-bg-elevated)" stroke={LOAD_COLOR[level]} strokeWidth={hl || active ? 3 : 2.25} />
              {load && load.queued > 0 && (
                <g transform="translate(7,-9)">
                  <rect width={load.queued > 9 ? 17 : 12} height={12} rx={6} fill="var(--color-status-red)" />
                  <text x={load.queued > 9 ? 8.5 : 6} y={9} textAnchor="middle" style={{ fontSize: 8.5, fontWeight: 700, fill: "#fff" }}>{load.queued}</text>
                </g>
              )}
              <text x={-9} y={3.5} textAnchor="end" style={{ fontSize: 9.5, fill: "var(--color-fg-muted)", fontWeight: hl ? 600 : 400 }}>
                {n.id}
              </text>
              <rect x={-10} y={-10} width={20} height={20} fill="transparent" />
            </g>
          );
        })}

        {user && (() => {
          const [x, y] = project(user.lon, user.lat);
          return (
            <g transform={`translate(${x},${y})`} pointerEvents="none">
              <circle r={11} fill="var(--color-blue)" opacity={0.16} />
              <circle r={5} fill="var(--color-blue)" stroke="var(--color-bg-elevated)" strokeWidth={2} />
              <text x={9} y={-8} style={{ fontSize: 11, fontWeight: 600, fill: "var(--color-blue)" }}>You · {user.city}</text>
            </g>
          );
        })()}
      </svg>

      {hovered && live && (
        <NodeTip x={nodePos(hovered.id)[0] / W} y={nodePos(hovered.id)[1] / H}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>{hovered.id} · {hovered.city}</div>
          <TipRow k="Zone grid" v={`${live.grid[hovered.zone].carbon_intensity.toFixed(0)} g/kWh`} />
          <TipRow k="Servers busy" v={`${live.nodes[hovered.id].busy} / ${hovered.servers}`} />
          <TipRow k="Waiting" v={`${live.nodes[hovered.id].queued}`} />
          {previewRow && <TipRow k="First token for you" v={fmtMs(previewRow.ttft_ms)} />}
          {previewRow && <TipRow k="Network RTT" v={fmtMs(previewRow.rtt_ms)} />}
        </NodeTip>
      )}
    </div>
    </div>
      {legend && <Legend />}
    </div>
  );
}

function RoutePath({ from, to, path }: { from: [number, number]; to: [number, number]; path: MapPath }) {
  const [x1, y1] = from;
  const [x2, y2] = to;
  const len = Math.hypot(x2 - x1, y2 - y1);
  // Bow the line sideways so short hops and long hops both read as a path.
  const bow = Math.min(60, 12 + len * 0.18);
  const mx = (x1 + x2) / 2 - ((y2 - y1) / (len || 1)) * bow;
  const my = (y1 + y2) / 2 + ((x2 - x1) / (len || 1)) * bow;
  const color = path.kind === "cache" ? "var(--color-status-green)" : path.kind === "preview" ? "var(--color-fg-faint)" : "var(--color-fg)";
  return (
    <path d={`M${x1},${y1} Q${mx},${my} ${x2},${y2}`} fill="none" stroke={color}
      strokeWidth={path.kind === "preview" ? 1.25 : 2} strokeDasharray={path.kind === "preview" ? "3 4" : undefined}
      className={path.pending ? "ef-path-live" : undefined} strokeLinecap="round" pointerEvents="none" />
  );
}

function NodeTip({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const left = x > 0.6;
  return (
    <div className="ob-card" style={{
      position: "absolute", top: `${y * 100}%`, [left ? "right" : "left"]: `${(left ? 1 - x : x) * 100 + 3}%`,
      transform: "translateY(-50%)", padding: "8px 10px", fontSize: 12, minWidth: 170, pointerEvents: "none", zIndex: 2,
      boxShadow: "var(--shadow-popover)",
    }}>
      {children}
    </div>
  );
}

function TipRow({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, lineHeight: 1.6 }}>
      <span style={{ color: "var(--color-fg-muted)" }}>{k}</span>
      <span style={{ fontVariantNumeric: "tabular-nums" }}>{v}</span>
    </div>
  );
}

function Legend() {
  const lo = INTENSITY_STOPS[0];
  const hi = INTENSITY_STOPS[INTENSITY_STOPS.length - 1];
  const grad = Array.from({ length: 9 }, (_, i) => intensityColor(lo + ((hi - lo) * i) / 8, 0.75)).join(", ");
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", fontSize: 11, color: "var(--color-fg-muted)", marginTop: 6 }}>
      <div>
        <div style={{ marginBottom: 4 }}>Grid carbon intensity (gCO₂/kWh)</div>
        <div style={{ width: 180, height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${grad})` }} />
        <div style={{ display: "flex", justifyContent: "space-between", width: 180, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>
          <span>≤{lo}</span><span>{hi}+</span>
        </div>
      </div>
      <div style={{ display: "flex", gap: 12 }}>
        {(["free", "busy", "queued"] as const).map((l) => (
          <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 999, border: `2px solid ${LOAD_COLOR[l]}` }} />
            {l === "free" ? "server free" : l === "busy" ? "all busy" : "requests waiting"}
          </span>
        ))}
      </div>
    </div>
  );
}
