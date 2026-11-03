import { useEffect, useState } from "react";

export type ZoneId = "IN-NO" | "IN-WE" | "IN-SO" | "IN-EA" | "IN-NE";

export type City = { city: string; state: string; lat: number; lon: number; zone: ZoneId };
export type User = City & { source: "explicit" | "default" | "geoip"; edge: string };
/** What the client sends: a picked city, or GeoIP coordinates. */
export type Loc = { city: string; state?: string; lat?: number; lon?: number; source: "explicit" | "geoip" };
export type Policy = "joint" | "rules";
export type Score = { carbon_cost: number; quality: number; latency: number; total: number };
export type Debts = {
  Q: number; Z: number; V: number; epsilon: number; slo_ms: number;
  cost_weight: number; carbon_ref_g: number; usd_ref: number; p_min: number;
};

export type TopoNode = {
  id: string;
  zone: ZoneId;
  city: string;
  lat: number;
  lon: number;
  servers: number;
  decode_tok_s: number;
  pue: number;
};

export type Topology = {
  zones: Record<ZoneId, { name: string }>;
  cities: City[];
  nodes: TopoNode[];
  slo_ms: number;
  usd_inr: number;
};

export type ZoneGrid = {
  zone: ZoneId;
  carbon_intensity: number;
  renewable_pct: number | null;
  fossil_free_pct: number | null;
  datetime: string | null;
  is_estimated: boolean | null;
  source: "electricitymaps" | "synthetic";
  error: string | null;
};

export type NodeLoad = { in_system: number; servers: number; busy: number; queued: number; demo_in_flight: number };

export type RouteRow = {
  node: string;
  zone: ZoneId;
  city: string;
  servers: number;
  in_system: number;
  intensity: number;
  rtt_ms: number;
  wait_ms: number;
  prefill_ms: number;
  ttft_ms: number;
  carbon_g: number;
  usd: number;
  feasible: boolean;
  score: Score;
};

export type LiveState = {
  grid: Record<ZoneId, ZoneGrid>;
  nodes: Record<string, NodeLoad>;
  surge: Record<ZoneId, number>;
  user: User;
  preview: { routes: RouteRow[]; choice: string; baseline_region: string };
  cache_entries: number;
  debts: Debts;
  sampler: { last_fetch: number | null; stored: number; every_s: number };
};

export type History = { zones: Partial<Record<ZoneId, { t: string; g: number }[]>>; rows: number; path: string };

export const ZONE_ORDER: ZoneId[] = ["IN-NO", "IN-WE", "IN-SO", "IN-EA", "IN-NE"];

export function useTopology() {
  const [topo, setTopo] = useState<Topology | null>(null);
  useEffect(() => {
    fetch("/api/topology").then((r) => r.json()).then(setTopo).catch(() => setTopo(null));
  }, []);
  return topo;
}

export const locQuery = (l: Loc | null) =>
  l ? new URLSearchParams(Object.entries(l).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)])).toString() : "";

/** Poll grid + queues + route preview. Queues move every second, grid every 5 min. */
export function useLive(loc: Loc | null, policy: Policy, everyMs = 1500) {
  const q = `${locQuery(loc)}&policy=${policy}`;
  const [live, setLive] = useState<LiveState | null>(null);
  const [offline, setOffline] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let stop = false;
    const load = () =>
      fetch(`/api/live?${q}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d) => { if (!stop) { setLive(d); setOffline(false); } })
        .catch(() => { if (!stop) setOffline(true); });
    load();
    const t = setInterval(load, everyMs);
    return () => { stop = true; clearInterval(t); };
  }, [q, everyMs, tick]);
  return { live, offline, refresh: () => setTick((t) => t + 1) };
}

export function useHistory(everyMs = 60_000) {
  const [h, setH] = useState<History | null>(null);
  useEffect(() => {
    const load = () => fetch("/api/history?hours=72").then((r) => r.json()).then(setH).catch(() => {});
    load();
    const t = setInterval(load, everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return h;
}

export async function locate(): Promise<Loc & { zone: ZoneId }> {
  const r = await fetch("/api/locate");
  const d = await r.json();
  if (!r.ok) throw new Error(d.detail ?? `GeoIP failed (${r.status})`);
  return { city: d.city, state: d.state, lat: d.lat, lon: d.lon, source: "geoip", zone: d.zone };
}

export async function setSurge(zone: ZoneId, factor: number) {
  await fetch("/api/surge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ zone, factor }) });
}

/** Sequential scale for grid intensity (gCO2/kWh): clean teal → amber → dirty brick. */
const STOPS: [number, [number, number, number]][] = [
  [200, [27, 140, 110]],
  [450, [196, 160, 52]],
  [650, [214, 118, 52]],
  [850, [176, 64, 48]],
];
export function intensityColor(g: number, alpha = 1): string {
  if (g <= STOPS[0][0]) return rgba(STOPS[0][1], alpha);
  for (let i = 1; i < STOPS.length; i++) {
    const [x1, c1] = STOPS[i];
    const [x0, c0] = STOPS[i - 1];
    if (g <= x1) {
      const t = (g - x0) / (x1 - x0);
      return rgba(c0.map((v, k) => v + t * (c1[k] - v)) as [number, number, number], alpha);
    }
  }
  return rgba(STOPS[STOPS.length - 1][1], alpha);
}
const rgba = ([r, g, b]: [number, number, number], a: number) => `rgba(${r | 0}, ${g | 0}, ${b | 0}, ${a})`;
export const INTENSITY_STOPS = STOPS.map(([x]) => x);

export type LoadLevel = "free" | "busy" | "queued";
/** free: a server is idle · busy: every server is working, nobody waits · queued: requests are waiting. */
export const loadLevel = (l?: NodeLoad): LoadLevel => (!l || l.busy < l.servers ? "free" : l.queued > 0 ? "queued" : "busy");
export const LOAD_COLOR: Record<LoadLevel, string> = {
  free: "var(--color-status-green)",
  busy: "var(--color-status-yellow)",
  queued: "var(--color-status-red)",
};

export const fmtMs = (ms: number) => (ms >= 10_000 ? `${(ms / 1000).toFixed(0)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms.toFixed(0)} ms`);
export const fmtG = (g: number) => (g >= 1 ? `${g.toFixed(2)} g` : `${(g * 1000).toFixed(g * 1000 >= 10 ? 0 : 1)} mg`);
export const fmtInr = (inr: number) => (inr >= 1 ? `₹${inr.toFixed(2)}` : `${(inr * 100).toFixed(inr * 100 >= 1 ? 2 : 3)} paise`);
