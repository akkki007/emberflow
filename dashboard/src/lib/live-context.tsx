import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { MapPath } from "@/components/india/india-map";
import type { HitOption } from "@/components/india/panels";
import { streamChat, type ChatMessage } from "@/lib/chat";
import { locate, useHistory, useLive, useTopology, type History, type LiveState, type Loc, type Policy, type RouteRow, type Topology } from "@/lib/india";

/**
 * One live session shared by every Live-system page (chat, map, routes, fleet,
 * model, location). It sits above the router outlet, so a streaming answer keeps
 * going while you move between pages, and every page inspects the same request.
 */

export type Status = { llm_model: string; llm_key: boolean; jev_key: boolean; grid_key: boolean; cache_entries: number; jev_model?: string };

const LOC_KEY = "ef.loc";
const POLICY_KEY = "ef.policy";
const uid = () => Math.random().toString(36).slice(2);
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

function readLoc(): Loc | null {
  const fromUrl = new URLSearchParams(window.location.search).get("city"); // shareable: /chat?city=Chennai
  if (fromUrl) return { city: fromUrl, source: "explicit" };
  try {
    const raw = localStorage.getItem(LOC_KEY);
    if (raw) return JSON.parse(raw) as Loc;
    const old = localStorage.getItem("ef.city"); // earlier builds stored a bare city name
    return old ? { city: old, source: "explicit" } : null;
  } catch { return null; }
}
const readPolicy = (): Policy => { try { return localStorage.getItem(POLICY_KEY) === "rules" ? "rules" : "joint"; } catch { return "joint"; } };

type Ctx = {
  topo: Topology | null;
  live: LiveState | null;
  offline: boolean;
  history: History | null;
  status: Status | null;
  loadStatus: () => void;
  loc: Loc | null;
  pickCity: (city: string) => void;
  detect: () => Promise<void>;
  geoBusy: boolean;
  geoErr: string | null;
  policy: Policy;
  setPolicy: (p: Policy) => void;
  messages: ChatMessage[];
  send: (text: string) => Promise<void>;
  stop: () => void;
  busy: boolean;
  selected: string | null;
  setSelected: (id: string | null) => void;
  highlight: string | null;
  setHighlight: (n: string | null) => void;
  clearChat: () => void;
};

const LiveCtx = createContext<Ctx | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const topo = useTopology();
  const [loc, setLoc] = useState<Loc | null>(readLoc);
  const [policy, setPolicyState] = useState<Policy>(readPolicy);
  const { live, offline } = useLive(loc, policy);
  const history = useHistory();
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const loadStatus = () => { fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => setStatus(null)); };
  useEffect(() => { loadStatus(); }, []);

  const patch = (id: string, f: (m: ChatMessage) => ChatMessage) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? f(m) : m)));

  function pickLoc(l: Loc) {
    setLoc(l);
    store(LOC_KEY, JSON.stringify(l));
    setGeoErr(null);
  }
  async function detect() {
    setGeoBusy(true);
    try {
      const l = await locate();
      pickLoc({ city: l.city, state: l.state, lat: l.lat, lon: l.lon, source: "geoip" });
    } catch (e) {
      setGeoErr((e as Error).message);
    } finally {
      setGeoBusy(false);
    }
  }
  function setPolicy(p: Policy) {
    setPolicyState(p);
    store(POLICY_KEY, p);
  }

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const user: ChatMessage = { id: uid(), role: "user", content };
    const bot: ChatMessage = { id: uid(), role: "assistant", content: "", streaming: true };
    const convo = [...messages, user].filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((ms) => [...ms, user, bot]);
    setSelected(bot.id);
    setBusy(true);
    abort.current = new AbortController();
    try {
      await streamChat(convo, loc, policy, {
        decision: (d) => patch(bot.id, (m) => ({ ...m, decision: d })),
        token: (t) => patch(bot.id, (m) => ({ ...m, content: m.content + t })),
        receipt: (r) => patch(bot.id, (m) => ({ ...m, receipt: r })),
        admission: (a) => { patch(bot.id, (m) => ({ ...m, admission: a })); loadStatus(); },
        error: (e) => patch(bot.id, (m) => ({ ...m, error: e })),
      }, abort.current.signal);
    } catch (e) {
      if ((e as Error).name !== "AbortError") patch(bot.id, (m) => ({ ...m, error: (e as Error).message }));
    } finally {
      patch(bot.id, (m) => ({ ...m, streaming: false }));
      setBusy(false);
    }
  }

  const value: Ctx = {
    topo, live, offline, history, status, loadStatus, loc,
    pickCity: (city) => pickLoc({ city, source: "explicit" }),
    detect, geoBusy, geoErr, policy, setPolicy, messages, send,
    stop: () => abort.current?.abort(), busy, selected, setSelected, highlight, setHighlight,
    clearChat: () => { if (!busy) { setMessages([]); setSelected(null); } },
  };
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>;
}

export function useLiveCtx() {
  const c = useContext(LiveCtx);
  if (!c) throw new Error("useLiveCtx outside LiveProvider");
  return c;
}

/** The request every page is inspecting (the selected answer), or the live preview when none is. */
export function useInspected() {
  const { messages, selected, live, policy } = useLiveCtx();
  const sel = messages.find((m) => m.id === selected);
  const d = sel?.decision;
  const path: MapPath | null = useMemo(() => {
    if (d) return { node: d.action === "route" ? d.region! : d.user.edge, kind: d.action === "route" ? "route" : "cache", pending: sel?.streaming };
    if (live) return { node: live.preview.choice, kind: "preview" };
    return null;
  }, [d, sel?.streaming, live]);
  const routeRows: RouteRow[] = d?.routes ?? live?.preview.routes ?? [];
  const chosen = d ? (d.action === "route" ? d.region : null) : live?.preview.choice ?? null;
  const baseline = d?.baseline_region ?? live?.preview.baseline_region ?? "";
  const bestHit = d?.candidates.find((c) => c.score);
  const hitOption: HitOption | null = d?.hit_est && bestHit
    ? { label: `“${bestHit.prompt.slice(0, 40)}${bestHit.prompt.length > 40 ? "…" : ""}” p ${bestHit.jev_p?.toFixed(2)}`, ttft_ms: d.hit_est.ttft_ms,
        carbon_g: d.hit_est.carbon_g, score: bestHit.score, chosen: d.action !== "route" }
    : null;
  const joint = (d?.policy ?? policy) === "joint";
  return { sel, d, path, routeRows, chosen, baseline, hitOption, joint };
}

export function useTotals() {
  const { messages } = useLiveCtx();
  const receipts = messages.flatMap((m) => (m.receipt ? [m.receipt] : []));
  return {
    n: receipts.length,
    emitted: receipts.reduce((s, r) => s + r.carbon_g, 0),
    saved: receipts.reduce((s, r) => s + r.saved_g, 0),
    hits: receipts.filter((r) => r.action !== "route").length,
    inr: receipts.reduce((s, r) => s + r.cost_inr, 0),
    ttft: receipts.length ? receipts.reduce((s, r) => s + r.ttft_ms, 0) / receipts.length : null,
  };
}

/** Short label for an assistant message: the question that produced it. */
export function questionFor(messages: ChatMessage[], botId: string) {
  const i = messages.findIndex((m) => m.id === botId);
  const q = i > 0 ? messages[i - 1].content : "";
  return q.length > 60 ? `${q.slice(0, 60)}…` : q;
}
