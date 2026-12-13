import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Crosshair, MapPin } from "lucide-react";

import { questionFor, useLiveCtx, useTotals } from "@/lib/live-context";
import { ZONE_ORDER, fmtG, fmtInr, fmtMs, type Policy } from "@/lib/india";

/* ───────────── Layout shared by every Live-system page ───────────── */

export function LiveLayout() {
  const { topo, offline, loc } = useLiveCtx();
  const { pathname } = useLocation();
  if (!topo) {
    return <Centered>{offline ? "Backend offline. Start it with: uv run uvicorn server.app:app --port 8000" : "Loading the India fleet…"}</Centered>;
  }
  if (!loc && pathname !== "/location") return <Navigate to="/location" replace />;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, height: "calc(100vh - 56px - 48px)", minHeight: 620 }}>
      {loc && <LiveBar />}
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column" }}>
        <Outlet />
      </div>
    </div>
  );
}

/** Session strip: where you are, which policy decides, and what this session has cost and saved. */
function LiveBar() {
  const { topo, live, offline, loc, pickCity, detect, geoBusy, geoErr, policy, setPolicy, status } = useLiveCtx();
  const t = useTotals();
  if (!topo || !loc) return null;
  const missing = status ? [!status.llm_key && "OPENAI_API_KEY", !status.jev_key && "TYPESAFE_API_KEY", !status.grid_key && "ELECTRICITYMAPS_TOKEN"].filter(Boolean) : [];
  const known = topo.cities.some((c) => c.city === loc.city);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="ob-card-flat" style={{ padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span title={offline ? "Backend not answering" : "Backend live, polling every 1.5 s"} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--color-fg-muted)" }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: offline ? "var(--color-status-red)" : "var(--color-status-green)", boxShadow: offline ? undefined : "0 0 0 3px var(--color-status-green-bg)" }} />
            {offline ? "offline" : "live"}
          </span>
          <label style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "3px 8px", border: "1px solid var(--color-border)", borderRadius: "var(--radius-3)", fontSize: 13 }}>
            <MapPin size={13} style={{ color: "var(--color-blue)" }} />
            <select value={loc.city} onChange={(e) => pickCity(e.target.value)} aria-label="Your city"
              style={{ border: 0, background: "transparent", font: "inherit", color: "var(--color-fg)", outline: "none", cursor: "pointer" }}>
              {!known && <option value={loc.city}>{loc.city}{loc.state ? `, ${loc.state}` : ""} (by IP)</option>}
              {ZONE_ORDER.map((z) => (
                <optgroup key={z} label={`${topo.zones[z].name} (${z})`}>
                  {topo.cities.filter((c) => c.zone === z).map((c) => <option key={c.city} value={c.city}>{c.city}, {c.state}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <button type="button" className="ob-btn ob-btn-ghost" onClick={detect} disabled={geoBusy} title="Locate me by IP (ipapi.co)"
            style={{ height: 26, padding: "0 8px", fontSize: 12 }}>
            <Crosshair size={13} /> {geoBusy ? "Locating…" : "Detect"}
          </button>
          {live && <span className="ef-mono" style={{ fontSize: 11, color: "var(--color-fg-muted)" }}>
            zone {live.user.zone} · edge {live.user.edge}{live.user.source === "geoip" ? " · geoip" : ""}
          </span>}
          {geoErr && <span style={{ fontSize: 12, color: "var(--color-status-red)" }}>{geoErr}</span>}
          <PolicySwitch policy={policy} onChange={setPolicy} />
        </div>
        <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
          <Total label="CO₂ saved" value={fmtG(Math.max(0, t.saved))} accent />
          <Total label="CO₂ emitted" value={fmtG(t.emitted)} />
          <Total label="Cache hits" value={`${t.hits}/${t.n}`} />
          <Total label="Avg TTFT" value={t.ttft == null ? "—" : fmtMs(t.ttft)} />
          <Total label="Cost" value={fmtInr(t.inr)} />
          {live && policy === "joint" && (
            <button type="button" className="ob-btn ob-btn-ghost" title="Joint policy debts: Q = false-hit debt, Z = latency debt. Click to reset."
              onClick={() => fetch("/api/debts/reset", { method: "POST" })} style={{ height: "auto", padding: "2px 6px", display: "block", textAlign: "left" }}>
              <div style={{ fontSize: 10.5, color: "var(--color-fg-faint)" }}>Debts Q · Z</div>
              <div style={{ fontSize: 14, fontWeight: 600, fontFamily: "var(--font-display)", fontVariantNumeric: "tabular-nums" }}>
                {live.debts.Q.toFixed(2)} · {live.debts.Z.toFixed(2)}
              </div>
            </button>
          )}
        </div>
      </div>
      {missing.length > 0 && (
        <div className="ob-card-flat" style={{ padding: "6px 12px", fontSize: 12, background: "var(--color-bg-tinted-yellow)", border: "none" }}>
          Missing in <code>.env</code>: {missing.join(", ")}.
          {!status?.llm_key && " Routed questions run as a dry run (real routing, placeholder text)."}
          {!status?.jev_key && " Grey-zone matches count as misses; caching uses keyword rules."}
          {!status?.grid_key && " Grid values are synthetic (*)."}
        </div>
      )}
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

function Total({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, color: "var(--color-fg-faint)" }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 600, fontFamily: "var(--font-display)", color: accent ? "var(--color-status-green)" : "var(--color-fg-display)", fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
    </div>
  );
}

/* ───────────── Small pieces the live pages share ───────────── */

export function LiveHead({ step, title, description, actions }: { step: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 20, marginBottom: 14, flexWrap: "wrap" }}>
      <div style={{ minWidth: 0 }}>
        <div className="ob-eyebrow" style={{ fontSize: 11, marginBottom: 4 }}>Live system · {step}</div>
        <h1 style={{ fontSize: 22, margin: 0, color: "var(--color-fg-display)", letterSpacing: "-0.01em" }}>{title}</h1>
        {description && <p style={{ fontSize: 13, color: "var(--color-fg-muted)", lineHeight: 1.55, margin: "4px 0 0", maxWidth: 760 }}>{description}</p>}
      </div>
      {actions && <div style={{ display: "flex", gap: 8, alignItems: "center" }}>{actions}</div>}
    </div>
  );
}

export function PanelTitle({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, marginBottom: 10 }}>
      <span style={{ fontSize: 13, fontWeight: 600 }}>{title}</span>
      {hint && <span style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>{hint}</span>}
    </div>
  );
}

/** Which request the page inspects: any answered question, or the live preview. */
export function RequestSelect() {
  const { messages, selected, setSelected } = useLiveCtx();
  const answers = messages.filter((m) => m.role === "assistant");
  return (
    <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--color-fg-muted)" }}>
      Inspecting
      <select className="ob-input" value={selected ?? ""} onChange={(e) => setSelected(e.target.value || null)}
        style={{ height: 28, padding: "0 8px", fontSize: 12, maxWidth: 360, width: "auto" }}>
        <option value="">Live preview: the next new question</option>
        {answers.map((m, i) => (
          <option key={m.id} value={m.id}>#{i + 1} · {questionFor(messages, m.id) || "(question)"}{m.streaming ? " (streaming)" : ""}</option>
        ))}
      </select>
    </label>
  );
}

export function Centered({ children }: { children: ReactNode }) {
  return <div style={{ padding: "20vh 0", textAlign: "center", fontSize: 14, color: "var(--color-fg-muted)" }}>{children}</div>;
}

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "1fr auto", rowGap: 5, columnGap: 14, fontSize: 12 }}>
      {rows.map(([k, v], i) => (
        <div key={i} style={{ display: "contents" }}>
          <span style={{ color: "var(--color-fg-muted)" }}>{k}</span>
          <b style={{ color: "var(--color-fg)", fontWeight: 500, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{v}</b>
        </div>
      ))}
    </div>
  );
}
