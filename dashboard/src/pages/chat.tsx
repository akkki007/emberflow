import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Crosshair, MapPin, RotateCcw, Square } from "lucide-react";

import { DecisionPill, EcoReceipt } from "@/components/chat/eco-receipt";
import { IndiaMap, type MapPath } from "@/components/india/india-map";
import { DecisionTrace, FleetPanel, FormulaPanel, RouteTable } from "@/components/india/panels";
import { streamChat, type ChatMessage } from "@/lib/chat";
import {
  ZONE_ORDER, fmtG, fmtInr, fmtMs, locate, useHistory, useLive, useTopology, type Loc, type Policy, type Topology,
} from "@/lib/india";

type Status = { llm_model: string; llm_key: boolean; jev_key: boolean; grid_key: boolean; cache_entries: number };
type Tab = "routes" | "fleet" | "formula";

// Pairs of near-paraphrases: ask one, then the other, to see a cache hit.
const SUGGESTIONS = [
  "How do I reverse a list in Python?",
  "What's the best way to reverse a Python list?",
  "Why is the sky blue?",
  "Explain why the sky looks blue",
];
const LOC_KEY = "ef.loc";
const POLICY_KEY = "ef.policy";

const uid = () => Math.random().toString(36).slice(2);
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
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const readPolicy = (): Policy => { try { return localStorage.getItem(POLICY_KEY) === "rules" ? "rules" : "joint"; } catch { return "joint"; } };

export function ChatPage() {
  const topo = useTopology();
  const [loc, setLoc] = useState<Loc | null>(readLoc);
  const [policy, setPolicyState] = useState<Policy>(readPolicy);
  const { live, offline } = useLive(loc, policy);
  const history = useHistory();
  const [geoErr, setGeoErr] = useState<string | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selected, setSelected] = useState<string | null>(null); // assistant message shown on the right
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [tab, setTab] = useState<Tab>("routes");
  const [highlight, setHighlight] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // follow new text unless the user scrolled up

  const loadStatus = () => fetch("/api/status").then((r) => r.json()).then(setStatus).catch(() => setStatus(null));
  useEffect(() => { loadStatus(); }, []);
  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const patch = (id: string, f: (m: ChatMessage) => ChatMessage) =>
    setMessages((ms) => ms.map((m) => (m.id === id ? f(m) : m)));

  function pickLoc(l: Loc) {
    setLoc(l);
    store(LOC_KEY, JSON.stringify(l));
    setGeoErr(null);
  }
  function setPolicy(p: Policy) {
    setPolicyState(p);
    store(POLICY_KEY, p);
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

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const user: ChatMessage = { id: uid(), role: "user", content };
    const bot: ChatMessage = { id: uid(), role: "assistant", content: "", streaming: true };
    const history = [...messages, user].filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((ms) => [...ms, user, bot]);
    setSelected(bot.id);
    setInput("");
    setBusy(true);
    pinned.current = true;
    abort.current = new AbortController();
    try {
      await streamChat(history, loc, policy, {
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

  const receipts = messages.flatMap((m) => (m.receipt ? [m.receipt] : []));
  const totals = {
    emitted: receipts.reduce((s, r) => s + r.carbon_g, 0),
    saved: receipts.reduce((s, r) => s + r.saved_g, 0),
    hits: receipts.filter((r) => r.action !== "route").length,
    inr: receipts.reduce((s, r) => s + r.cost_inr, 0),
    ttft: receipts.length ? receipts.reduce((s, r) => s + r.ttft_ms, 0) / receipts.length : null,
  };
  const missing = status && [!status.llm_key && "OPENAI_API_KEY", !status.jev_key && "TYPESAFE_API_KEY", !status.grid_key && "ELECTRICITYMAPS_TOKEN"].filter(Boolean);
  const sel = messages.find((m) => m.id === selected);
  const d = sel?.decision;

  const path: MapPath | null = useMemo(() => {
    if (d) return { node: d.action === "route" ? d.region! : d.user.edge, kind: d.action === "route" ? "route" : "cache", pending: sel?.streaming };
    if (live) return { node: live.preview.choice, kind: "preview" };
    return null;
  }, [d, sel?.streaming, live]);

  if (!topo) {
    return <Centered>{offline ? "Backend offline. Start it with: uv run uvicorn server.app:app --port 8000" : "Loading the India fleet…"}</Centered>;
  }
  if (!loc) return <LocationGate topo={topo} onPick={(c) => pickLoc({ city: c, source: "explicit" })} onDetect={detect} busy={geoBusy} error={geoErr} />;
  const city = loc.city;

  const routeRows = d?.routes ?? live?.preview.routes ?? [];
  const chosen = d ? (d.action === "route" ? d.region : null) : live?.preview.choice ?? null;
  const baseline = d?.baseline_region ?? live?.preview.baseline_region ?? "";
  const bestHit = d?.candidates.find((c) => c.score);
  const hitOption = d?.hit_est && bestHit
    ? { label: `“${bestHit.prompt.slice(0, 40)}${bestHit.prompt.length > 40 ? "…" : ""}” p ${bestHit.jev_p?.toFixed(2)}`, ttft_ms: d.hit_est.ttft_ms,
        carbon_g: d.hit_est.carbon_g, score: bestHit.score, chosen: d.action !== "route" }
    : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, height: "calc(100vh - 56px - 48px)", minHeight: 640 }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h1 style={{ fontSize: 20, margin: 0 }}>Live routing</h1>
          <CityPicker topo={topo} loc={loc} onPick={(c) => pickLoc({ city: c, source: "explicit" })} />
          <button type="button" className="ob-btn ob-btn-ghost" onClick={detect} disabled={geoBusy} title="Locate me by IP (ipapi.co)"
            style={{ height: 28, padding: "0 8px", fontSize: 12 }}>
            <Crosshair size={13} /> {geoBusy ? "Locating…" : "Detect"}
          </button>
          {live && <span style={{ fontSize: 12, color: "var(--color-fg-muted)" }}>
            {live.user.zone} · edge {live.user.edge}{live.user.source === "geoip" ? " · by IP" : ""}
          </span>}
          {geoErr && <span style={{ fontSize: 12, color: "var(--color-status-red)" }}>{geoErr}</span>}
          <PolicySwitch policy={policy} onChange={setPolicy} />
        </div>
        <div style={{ display: "flex", gap: 22, alignItems: "center" }}>
          <Total label="CO₂ saved" value={fmtG(Math.max(0, totals.saved))} accent />
          <Total label="CO₂ emitted" value={fmtG(totals.emitted)} />
          <Total label="Cache hits" value={`${totals.hits}/${receipts.length}`} />
          <Total label="Avg first token" value={totals.ttft == null ? "—" : fmtMs(totals.ttft)} />
          <Total label="Cost" value={fmtInr(totals.inr)} />
          {live && policy === "joint" && (
            <button type="button" className="ob-btn ob-btn-ghost" title="Joint policy debts: Q = false-hit debt, Z = latency debt. Click to reset."
              onClick={() => fetch("/api/debts/reset", { method: "POST" })} style={{ height: "auto", padding: "2px 6px", display: "block", textAlign: "left" }}>
              <div style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>Debts Q · Z</div>
              <div style={{ fontSize: 15, fontWeight: 600, fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>
                {live.debts.Q.toFixed(2)} · {live.debts.Z.toFixed(2)}
              </div>
            </button>
          )}
        </div>
      </header>

      {missing && missing.length > 0 && (
        <div className="ob-card-flat" style={{ padding: "8px 12px", fontSize: 12, background: "var(--color-bg-tinted-yellow)", border: "none" }}>
          Missing in <code>.env</code>: {missing.join(", ")}.
          {!status?.llm_key && " Routed questions run as a dry run (real routing, placeholder text)."}
          {!status?.jev_key && " Grey-zone matches count as misses; caching uses keyword rules."}
          {!status?.grid_key && " Grid values are synthetic (*)."}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(340px, 400px) minmax(0, 1fr)", gap: 20, flex: 1, minHeight: 0 }}>
        {/* Chat column */}
        <section className="ob-card-flat" style={{ display: "flex", flexDirection: "column", minHeight: 0, padding: 0, overflow: "hidden" }}>
          <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
            style={{ flex: 1, overflowY: "auto", padding: 16 }}>
            {messages.length === 0 ? (
              <div style={{ paddingTop: 24 }}>
                <h2 style={{ fontSize: 22, marginBottom: 8 }}>Ask anything.</h2>
                <p style={{ fontSize: 13, color: "var(--color-fg-muted)", lineHeight: 1.55, marginBottom: 16 }}>
                  Watch the map: each question is answered from the cache at your edge when a past answer fits, otherwise by the
                  node with the cleanest grid that can still reply within {topo.slo_ms} ms.
                </p>
                <div style={{ display: "grid", gap: 6 }}>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" className="ob-btn ob-btn-secondary" onClick={() => send(s)}
                      style={{ height: "auto", padding: "8px 10px", justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", lineHeight: 1.4, fontWeight: 400, fontSize: 13 }}>
                      {s}
                    </button>
                  ))}
                </div>
                <p style={{ fontSize: 12, color: "var(--color-fg-faint)", marginTop: 10 }}>Ask one, then its paraphrase, to see a cache hit.</p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                {messages.map((m) => (m.role === "user"
                  ? <UserBubble key={m.id} m={m} />
                  : <BotMessage key={m.id} m={m} selected={m.id === selected} onSelect={() => setSelected(m.id)} />))}
              </div>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(input); }} style={{ padding: 12, borderTop: "1px solid var(--color-border-hairline)" }}>
            <div style={{ position: "relative" }}>
              <textarea className="ob-input" value={input} onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
                placeholder={`Ask from ${city}…`} rows={1}
                style={{ display: "block", height: "auto", minHeight: 46, maxHeight: 160, padding: "12px 48px 12px 12px", resize: "none", lineHeight: 1.45, borderRadius: "var(--radius-4)" }} />
              {busy ? (
                <button type="button" className="ob-btn ob-btn-secondary" aria-label="Stop" onClick={() => abort.current?.abort()} style={sendBtn}>
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button type="submit" className="ob-btn ob-btn-primary" aria-label="Send" disabled={!input.trim()} style={{ ...sendBtn, opacity: input.trim() ? 1 : 0.4 }}>
                  <ArrowUp size={15} strokeWidth={2.25} />
                </button>
              )}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 11, color: "var(--color-fg-faint)" }}>
              <span>Answers by {status?.llm_model ?? "gpt-4o-mini"}; nodes are simulated in front of it.</span>
              <button type="button" className="ob-btn ob-btn-ghost" style={{ height: 20, padding: "0 4px", fontSize: 11 }}
                onClick={() => fetch("/api/cache/clear", { method: "POST" }).then(loadStatus)}>
                <RotateCcw size={11} /> Clear cache ({status?.cache_entries ?? 0})
              </button>
            </div>
          </form>
        </section>

        {/* Network column */}
        <section style={{ overflowY: "auto", minHeight: 0, display: "flex", flexDirection: "column", gap: 16, paddingRight: 4 }}>
          <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 1fr) minmax(280px, 1fr)", gap: 16 }}>
            <div className="ob-card-flat" style={{ padding: 14 }}>
              <PanelTitle title="India fleet, live" hint={offline ? "backend offline" : "updates every 1.5 s"} />
              <IndiaMap topo={topo} live={live} path={path} highlight={highlight} onHighlight={setHighlight} />
            </div>
            <div className="ob-card-flat" style={{ padding: 14 }}>
              <PanelTitle
                title={sel ? "This request" : "Waiting for a question"}
                hint={sel && messages.filter((m) => m.role === "assistant").length > 1 ? "click any answer to inspect it" : undefined} />
              {sel ? (
                <DecisionTrace d={sel.decision} r={sel.receipt} a={sel.admission} streaming={sel.streaming} />
              ) : (
                <IdleSummary topo={topo} live={live} />
              )}
            </div>
          </div>

          <div className="ob-card-flat" style={{ padding: "4px 14px 14px" }}>
            <div className="ef-tabs" role="tablist">
              {([["routes", d ? "Route scoring" : "Route scoring (live preview)"], ["fleet", "Fleet & queues"], ["formula", "Formulas"]] as const).map(([k, label]) => (
                <button key={k} type="button" role="tab" className="ef-tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>
              ))}
            </div>
            <div style={{ paddingTop: 12 }}>
              {tab === "routes" && <RouteTable rows={routeRows} chosen={chosen} baseline={baseline} slo={topo.slo_ms}
                highlight={highlight} onHighlight={setHighlight} joint={(d?.policy ?? policy) === "joint"} hit={hitOption} />}
              {tab === "fleet" && <FleetPanel topo={topo} live={live} history={history} highlight={highlight} onHighlight={setHighlight} />}
              {tab === "formula" && <FormulaPanel d={d} r={sel?.receipt} topo={topo} policy={policy} debts={live?.debts} />}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

const sendBtn: React.CSSProperties = { position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", width: 30, height: 30, padding: 0, borderRadius: 999 };

function PanelTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
      <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
      {hint && <span style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>{hint}</span>}
    </div>
  );
}

function IdleSummary({ topo, live }: { topo: Topology; live: ReturnType<typeof useLive>["live"] }) {
  if (!live) return <div style={{ fontSize: 13, color: "var(--color-fg-muted)" }}>Connecting…</div>;
  const cleanest = [...ZONE_ORDER].sort((a, b) => live.grid[a].carbon_intensity - live.grid[b].carbon_intensity);
  const row = live.preview.routes.find((r) => r.node === live.preview.choice)!;
  const free = Object.values(live.nodes).filter((n) => n.busy < n.servers).length;
  return (
    <div style={{ fontSize: 13, lineHeight: 1.6, color: "var(--color-fg-muted)" }}>
      <p style={{ margin: "0 0 10px" }}>
        A new question from <b style={{ color: "var(--color-fg)" }}>{live.user.city}</b> that misses the cache would go to{" "}
        <b style={{ color: "var(--color-fg)" }}>{row.node}</b> in {row.city} ({topo.zones[row.zone].name}), first token in about {fmtMs(row.ttft_ms)}.
        The dashed line on the map shows it.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr auto", rowGap: 4, fontSize: 12 }}>
        <span>Cleanest zone now</span><b style={{ color: "var(--color-fg)" }}>{topo.zones[cleanest[0]].name} · {live.grid[cleanest[0]].carbon_intensity.toFixed(0)} g/kWh</b>
        <span>Dirtiest zone now</span><b style={{ color: "var(--color-fg)" }}>{topo.zones[cleanest[4]].name} · {live.grid[cleanest[4]].carbon_intensity.toFixed(0)} g/kWh</b>
        <span>Nodes with a free server</span><b style={{ color: "var(--color-fg)" }}>{free} / {topo.nodes.length}</b>
        <span>Answers in cache</span><b style={{ color: "var(--color-fg)" }}>{live.cache_entries}</b>
        <span>Grid data</span><b style={{ color: "var(--color-fg)" }}>{Object.values(live.grid).every((g) => g.source === "electricitymaps") ? "Electricity Maps (live estimates)" : "synthetic fallback in use (*)"}</b>
      </div>
    </div>
  );
}

function PolicySwitch({ policy, onChange }: { policy: Policy; onChange: (p: Policy) => void }) {
  const opt = (p: Policy, label: string, hint: string) => (
    <button type="button" onClick={() => onChange(p)} title={hint} aria-pressed={policy === p}
      style={{ border: 0, cursor: "pointer", font: "inherit", fontSize: 12, padding: "3px 10px", borderRadius: "var(--radius-2)",
        background: policy === p ? "var(--color-bg-elevated)" : "transparent", color: policy === p ? "var(--color-fg)" : "var(--color-fg-muted)",
        boxShadow: policy === p ? "var(--shadow-1)" : "none", fontWeight: policy === p ? 500 : 400 }}>
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Decision policy" style={{ display: "inline-flex", padding: 2, borderRadius: "var(--radius-3)", background: "var(--color-nav-active-bg)" }}>
      {opt("joint", "Joint policy", "Phase 4: one drift-plus-penalty score for reuse and every node")}
      {opt("rules", "Rules", "Baseline: fixed reuse threshold, then greenest node within the SLO")}
    </div>
  );
}

function CityPicker({ topo, loc, onPick }: { topo: Topology; loc: Loc; onPick: (c: string) => void }) {
  const known = topo.cities.some((c) => c.city === loc.city);
  const city = loc.city;
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "4px 8px", border: "1px solid var(--color-border)", borderRadius: "var(--radius-3)", fontSize: 13 }}>
      <MapPin size={13} style={{ color: "var(--color-blue)" }} />
      <select value={city} onChange={(e) => onPick(e.target.value)} aria-label="Your city"
        style={{ border: 0, background: "transparent", font: "inherit", color: "var(--color-fg)", outline: "none", cursor: "pointer" }}>
        {!known && <option value={city}>{city}{loc.state ? `, ${loc.state}` : ""} (by IP)</option>}
        {ZONE_ORDER.map((z) => (
          <optgroup key={z} label={`${topo.zones[z].name} (${z})`}>
            {topo.cities.filter((c) => c.zone === z).map((c) => <option key={c.city} value={c.city}>{c.city}, {c.state}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
  );
}

function LocationGate({ topo, onPick, onDetect, busy, error }: {
  topo: Topology; onPick: (c: string) => void; onDetect: () => void; busy: boolean; error: string | null;
}) {
  return (
    <div style={{ maxWidth: 760, margin: "6vh auto 0" }}>
      <div className="ob-eyebrow" style={{ fontSize: 11, marginBottom: 8 }}>Step 1 of 2</div>
      <h2 style={{ fontSize: 28, marginBottom: 8 }}>Where are you asking from?</h2>
      <p style={{ fontSize: 14, color: "var(--color-fg-muted)", lineHeight: 1.55, marginBottom: 24, maxWidth: 560 }}>
        Your city sets your grid zone, your nearest cache edge and the network delay to every node. We only use it for routing;
        you can change it any time.
      </p>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 28 }}>
        <button type="button" className="ob-btn ob-btn-primary" onClick={onDetect} disabled={busy} style={{ height: 34 }}>
          <Crosshair size={14} /> {busy ? "Locating…" : "Detect my location"}
        </button>
        <span style={{ fontSize: 12, color: error ? "var(--color-status-red)" : "var(--color-fg-faint)", maxWidth: 420, lineHeight: 1.45 }}>
          {error ?? "Looks up your IP with ipapi.co, once, only when you click. City-level at best: ISPs often resolve to a hub city."}
        </span>
      </div>
      <div style={{ fontSize: 12, fontWeight: 500, color: "var(--color-fg-muted)", marginBottom: 10 }}>Or pick your city</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 20 }}>
        {ZONE_ORDER.map((z) => (
          <div key={z}>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{topo.zones[z].name} <span style={{ color: "var(--color-fg-faint)", fontWeight: 400 }}>{z}</span></div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {topo.cities.filter((c) => c.zone === z).map((c) => (
                <button key={c.city} type="button" className="ob-btn ob-btn-secondary" onClick={() => onPick(c.city)}
                  title={c.state} style={{ height: 28, padding: "0 10px", fontSize: 13, fontWeight: 400 }}>
                  {c.city}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div style={{ padding: "20vh 0", textAlign: "center", fontSize: 14, color: "var(--color-fg-muted)" }}>{children}</div>;
}

function Total({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 600, fontFamily: "var(--font-display)", color: accent ? "var(--color-status-green)" : "var(--color-fg-display)", fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
    </div>
  );
}

function UserBubble({ m }: { m: ChatMessage }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <div style={{ maxWidth: "85%", background: "var(--color-bg-soft)", border: "1px solid var(--color-border-hairline)", borderRadius: "var(--radius-5)", padding: "8px 12px", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
        {m.content}
      </div>
    </div>
  );
}

function BotMessage({ m, selected, onSelect }: { m: ChatMessage; selected: boolean; onSelect: () => void }) {
  return (
    <div onClick={onSelect} style={{ cursor: "pointer", borderLeft: `2px solid ${selected ? "var(--color-fg)" : "transparent"}`, paddingLeft: 10, marginLeft: -12 }}>
      <div style={{ marginBottom: 6 }}><DecisionPill d={m.decision} streaming={m.streaming} /></div>
      {m.content && (
        <div className="ef-markdown" style={{ fontSize: 14, lineHeight: 1.6, color: "var(--color-fg)" }}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
        </div>
      )}
      {m.streaming && !m.content && !m.error && (
        <div style={{ fontSize: 13, color: "var(--color-fg-faint)", animation: "pulse 1.4s ease-in-out infinite" }}>Thinking…</div>
      )}
      {m.error && (
        <div className="ob-card-flat" style={{ padding: "8px 10px", fontSize: 12, color: "var(--color-status-red)", background: "var(--color-status-red-bg)", border: "none" }}>
          {m.error}
        </div>
      )}
      {m.receipt && <EcoReceipt r={m.receipt} admission={m.admission} decision={m.decision} />}
    </div>
  );
}
