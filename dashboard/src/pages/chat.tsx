import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Leaf, RotateCcw, Square } from "lucide-react";

import { DecisionPill, EcoReceipt } from "@/components/chat/eco-receipt";
import { GridPanel } from "@/components/chat/grid-panel";
import { streamChat, type ChatMessage } from "@/lib/chat";

type Status = { llm_model: string; llm_key: boolean; jev_key: boolean; grid_key: boolean; cache_entries: number };

// Pairs of near-paraphrases: ask one, then the other, to see a cache hit.
const SUGGESTIONS = [
  "How do I reverse a list in Python?",
  "What's the best way to reverse a Python list?",
  "Why is the sky blue?",
  "Explain why the sky looks blue",
];

const uid = () => Math.random().toString(36).slice(2);
const fmtG = (g: number) => (g >= 1 ? `${g.toFixed(2)} g` : `${(g * 1000).toFixed(1)} mg`);

export function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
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

  async function send(text: string) {
    const content = text.trim();
    if (!content || busy) return;
    const user: ChatMessage = { id: uid(), role: "user", content };
    const bot: ChatMessage = { id: uid(), role: "assistant", content: "", streaming: true };
    const history = [...messages, user].filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
    setMessages((ms) => [...ms, user, bot]);
    setInput("");
    setBusy(true);
    pinned.current = true;
    abort.current = new AbortController();
    try {
      await streamChat(history, {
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
    cost: receipts.reduce((s, r) => s + r.cost_usd, 0),
  };
  const missing = status && [!status.llm_key && "OPENAI_API_KEY", !status.jev_key && "TYPESAFE_API_KEY", !status.grid_key && "ELECTRICITYMAPS_TOKEN"].filter(Boolean);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 320px", gap: 28, height: "calc(100vh - 56px - 48px)" }}>
      <section style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
          style={{ flex: 1, overflowY: "auto", padding: "0 12px" }}
        >
          {messages.length === 0 ? (
            <div style={{ maxWidth: 560, margin: "10vh auto 0", textAlign: "center" }}>
              <div className="ob-eyebrow" style={{ fontSize: 11, marginBottom: 8 }}>Carbon-aware chat</div>
              <h2 style={{ fontSize: 32, marginBottom: 10 }}>Ask anything.</h2>
              <p style={{ fontSize: 14, color: "var(--color-fg-muted)", lineHeight: 1.55, marginBottom: 24 }}>
                Every answer is served the greenest way that still feels instant: from the semantic cache when Jev says a
                past answer fits, otherwise from the region with the cleanest grid right now. Each reply shows its footprint.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className="ob-btn ob-btn-secondary" onClick={() => send(s)}
                    style={{ height: "auto", padding: "10px 12px", justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", lineHeight: 1.4, fontWeight: 400 }}>
                    {s}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 12, color: "var(--color-fg-faint)", marginTop: 12 }}>Tip: ask a question, then a paraphrase of it.</p>
            </div>
          ) : (
            <div style={{ maxWidth: 920, margin: "0 auto", display: "flex", flexDirection: "column", gap: 24, padding: "4px 0 16px" }}>
              {messages.map((m) => (m.role === "user" ? <UserBubble key={m.id} m={m} /> : <BotMessage key={m.id} m={m} />))}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); send(input); }}
          style={{ maxWidth: 920, width: "100%", margin: "12px auto 0", padding: "0 12px" }}
        >
          <div style={{ position: "relative" }}>
          <textarea
            className="ob-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
            placeholder="Message emberflow…"
            rows={1}
            style={{ display: "block", height: "auto", minHeight: 52, maxHeight: 200, padding: "15px 52px 15px 14px", resize: "none", lineHeight: 1.45, borderRadius: "var(--radius-5)" }}
          />
          {busy ? (
            <button type="button" className="ob-btn ob-btn-secondary" aria-label="Stop" onClick={() => abort.current?.abort()}
              style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 32, height: 32, padding: 0, borderRadius: 999 }}>
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="ob-btn ob-btn-primary" aria-label="Send" disabled={!input.trim()}
              style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", width: 32, height: 32, padding: 0, borderRadius: 999, opacity: input.trim() ? 1 : 0.4 }}>
              <ArrowUp size={16} strokeWidth={2.25} />
            </button>
          )}
          </div>
          <div style={{ fontSize: 11, color: "var(--color-fg-faint)", textAlign: "center", marginTop: 6 }}>
            Answers by {status?.llm_model ?? "gpt-4o-mini"}. Regions are simulated in front of one endpoint; grid data is real, energy is modelled.
          </div>
        </form>
      </section>

      <aside style={{ display: "flex", flexDirection: "column", gap: 16, overflowY: "auto", minHeight: 0 }}>
        {missing && missing.length > 0 && (
          <div className="ob-card-flat" style={{ padding: "12px 14px", fontSize: 12, background: "var(--color-bg-tinted-yellow)", border: "none", lineHeight: 1.5 }}>
            Missing in <code>.env</code>: {missing.join(", ")}.
          </div>
        )}
        <div className="ob-card-flat" style={{ padding: "16px" }}>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13, fontWeight: 600, marginBottom: 12 }}>
            <Leaf size={14} style={{ color: "var(--color-status-green)" }} /> This session
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
            <Total label="CO₂ saved" value={fmtG(Math.max(0, totals.saved))} accent />
            <Total label="CO₂ emitted" value={fmtG(totals.emitted)} />
            <Total label="Cache hits" value={`${totals.hits} / ${receipts.length}`} />
            <Total label="Cost" value={`$${totals.cost.toFixed(4)}`} />
          </div>
          <div style={{ fontSize: 11, color: "var(--color-fg-faint)", marginTop: 10, lineHeight: 1.45 }}>
            Saved = what latency-only routing would have emitted for the same tokens, minus what this reply emitted.
          </div>
        </div>
        <GridPanel />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: "var(--color-fg-muted)", padding: "0 4px" }}>
          <span>{status ? `${status.cache_entries} cached answers` : "backend offline"}</span>
          <button type="button" className="ob-btn ob-btn-ghost" style={{ height: 26, padding: "0 8px", fontSize: 12 }}
            onClick={() => fetch("/api/cache/clear", { method: "POST" }).then(loadStatus)}>
            <RotateCcw size={12} /> Clear cache
          </button>
        </div>
      </aside>
    </div>
  );
}

function Total({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600, fontFamily: "var(--font-display)", color: accent ? "var(--color-status-green)" : "var(--color-fg-display)", fontVariantNumeric: "tabular-nums" }}>
        {value}
      </div>
    </div>
  );
}

function UserBubble({ m }: { m: ChatMessage }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <div style={{ maxWidth: "78%", background: "var(--color-bg-soft)", border: "1px solid var(--color-border-hairline)", borderRadius: "var(--radius-5)", padding: "10px 14px", fontSize: 15, lineHeight: 1.55, whiteSpace: "pre-wrap" }}>
        {m.content}
      </div>
    </div>
  );
}

function BotMessage({ m }: { m: ChatMessage }) {
  return (
    <div>
      <div style={{ marginBottom: 8 }}>
        <DecisionPill d={m.decision} streaming={m.streaming} />
      </div>
      {m.content && (
        <div className="ef-markdown" style={{ fontSize: 15, lineHeight: 1.65, color: "var(--color-fg)" }}>
          <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
        </div>
      )}
      {m.streaming && !m.content && !m.error && (
        <div style={{ fontSize: 14, color: "var(--color-fg-faint)", animation: "pulse 1.4s ease-in-out infinite" }}>Thinking…</div>
      )}
      {m.error && (
        <div className="ob-card-flat" style={{ padding: "10px 12px", fontSize: 13, color: "var(--color-status-red)", background: "var(--color-status-red-bg)", border: "none" }}>
          {m.error}
        </div>
      )}
      {m.receipt && <EcoReceipt r={m.receipt} admission={m.admission} decision={m.decision} />}
    </div>
  );
}
