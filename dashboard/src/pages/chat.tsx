import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ArrowUp, Calculator, Map as MapIcon, Route, RotateCcw, Square, Trash2 } from "lucide-react";

import { DecisionPill, EcoReceipt } from "@/components/chat/eco-receipt";
import { DecisionTrace } from "@/components/india/panels";
import { LiveHead, PanelTitle } from "@/components/live/live-shell";
import type { ChatMessage } from "@/lib/chat";
import { fmtMs } from "@/lib/india";
import { useInspected, useLiveCtx } from "@/lib/live-context";

// Pairs of near-paraphrases: ask one, then the other, to see a cache hit.
const SUGGESTIONS = [
  "How do I reverse a list in Python?",
  "What's the best way to reverse a Python list?",
  "Why is the sky blue?",
  "Explain why the sky looks blue",
];

/** Live system · 01: the question-and-answer console. Every answer carries its routing decision and eco receipt. */
export function ChatPage() {
  const { topo, live, loc, messages, send, stop, busy, selected, setSelected, status, loadStatus, clearChat } = useLiveCtx();
  const { sel } = useInspected();
  const [input, setInput] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true); // follow new text unless the user scrolled up

  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  if (!topo || !loc) return null;
  const submit = (text: string) => {
    if (!text.trim() || busy) return;
    pinned.current = true;
    setInput("");
    send(text);
  };
  const answers = messages.filter((m) => m.role === "assistant").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 560 }}>
      <LiveHead step="01" title="Chat console"
        description={<>Ask a question as a user in {loc.city}. The router decides reuse vs. routing before the first token; the full
          decision is on the right, the map and score table on their own pages.</>}
        actions={messages.length > 0 && (
          <button type="button" className="ob-btn ob-btn-ghost" onClick={clearChat} disabled={busy} style={{ height: 28, fontSize: 12 }}>
            <Trash2 size={13} /> New conversation
          </button>
        )} />

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(320px, 400px)", gap: 18, flex: 1, minHeight: 0 }}>
        {/* Conversation */}
        <section className="ob-card-flat" style={{ display: "flex", flexDirection: "column", minHeight: 0, padding: 0, overflow: "hidden" }}>
          <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}
            style={{ flex: 1, overflowY: "auto", padding: "18px 22px" }}>
            {messages.length === 0 ? (
              <div style={{ maxWidth: 560, paddingTop: 20 }}>
                <h2 style={{ fontSize: 22, marginBottom: 8 }}>Ask anything.</h2>
                <p style={{ fontSize: 13, color: "var(--color-fg-muted)", lineHeight: 1.6, marginBottom: 16 }}>
                  Each question is answered from the semantic cache at your edge when a past answer fits, otherwise by the node with
                  the cleanest grid that can still reply within {topo.slo_ms} ms.
                </p>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  {SUGGESTIONS.map((s) => (
                    <button key={s} type="button" className="ob-btn ob-btn-secondary" onClick={() => submit(s)}
                      style={{ height: "auto", padding: "9px 11px", justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", lineHeight: 1.4, fontWeight: 400, fontSize: 13 }}>
                      {s}
                    </button>
                  ))}
                </div>
                <p style={{ fontSize: 12, color: "var(--color-fg-faint)", marginTop: 10 }}>Ask one, then its paraphrase, to see a cache hit.</p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 20, maxWidth: 820 }}>
                {messages.map((m) => (m.role === "user"
                  ? <UserBubble key={m.id} m={m} />
                  : <BotMessage key={m.id} m={m} selected={m.id === selected} onSelect={() => setSelected(m.id)} />))}
              </div>
            )}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); submit(input); }} style={{ padding: 12, borderTop: "1px solid var(--color-border-hairline)" }}>
            <div style={{ position: "relative" }}>
              <textarea className="ob-input" value={input} onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(input); } }}
                placeholder={`Ask from ${loc.city}…`} rows={1}
                style={{ display: "block", height: "auto", minHeight: 46, maxHeight: 160, padding: "12px 48px 12px 12px", resize: "none", lineHeight: 1.45, borderRadius: "var(--radius-4)" }} />
              {busy ? (
                <button type="button" className="ob-btn ob-btn-secondary" aria-label="Stop" onClick={stop} style={sendBtn}>
                  <Square size={12} fill="currentColor" />
                </button>
              ) : (
                <button type="submit" className="ob-btn ob-btn-primary" aria-label="Send" disabled={!input.trim()} style={{ ...sendBtn, opacity: input.trim() ? 1 : 0.4 }}>
                  <ArrowUp size={15} strokeWidth={2.25} />
                </button>
              )}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 6, fontSize: 11, color: "var(--color-fg-faint)" }}>
              <span>Answers by {status?.llm_model ?? "gpt-4o-mini"}; the 15 India nodes are simulated in front of it.</span>
              <button type="button" className="ob-btn ob-btn-ghost" style={{ height: 20, padding: "0 4px", fontSize: 11 }}
                onClick={() => fetch("/api/cache/clear", { method: "POST" }).then(loadStatus)}>
                <RotateCcw size={11} /> Clear cache ({status?.cache_entries ?? 0})
              </button>
            </div>
          </form>
        </section>

        {/* Decision trace for the selected answer */}
        <aside style={{ display: "flex", flexDirection: "column", gap: 14, minHeight: 0, overflowY: "auto" }}>
          <div className="ob-card-flat" style={{ padding: 14 }}>
            <PanelTitle title={sel ? "Decision trace" : "Waiting for a question"}
              hint={sel && answers > 1 ? "click any answer to inspect it" : undefined} />
            {sel ? <DecisionTrace d={sel.decision} r={sel.receipt} a={sel.admission} streaming={sel.streaming} />
              : live && <p style={{ fontSize: 13, color: "var(--color-fg-muted)", lineHeight: 1.6, margin: 0 }}>
                  A new question that misses the cache would go to <b style={{ color: "var(--color-fg)" }}>{live.preview.choice}</b>
                  {" "}(first token ≈ {fmtMs(live.preview.routes.find((r) => r.node === live.preview.choice)?.ttft_ms ?? 0)}).
                  The five steps of the decision appear here as soon as you ask.
                </p>}
          </div>
          <div className="ob-card-flat" style={{ padding: 14 }}>
            <PanelTitle title="Inspect this request" />
            <div style={{ display: "grid", gap: 6 }}>
              <JumpLink to="/map" Icon={MapIcon} title="Network map" hint="the path on the India grid" />
              <JumpLink to="/routes" Icon={Route} title="Route scoring" hint="all 15 nodes, every term" />
              <JumpLink to="/model" Icon={Calculator} title="Cost model" hint="the formulas with these numbers" />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

const sendBtn: React.CSSProperties = { position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", width: 30, height: 30, padding: 0, borderRadius: 999 };

function JumpLink({ to, Icon, title, hint }: { to: string; Icon: typeof MapIcon; title: string; hint: string }) {
  return (
    <Link to={to} className="ob-btn ob-btn-secondary" style={{ height: "auto", padding: "8px 10px", justifyContent: "flex-start", gap: 10, fontWeight: 400 }}>
      <Icon size={15} style={{ color: "var(--color-fg-muted)", flexShrink: 0 }} />
      <span style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: 1.3 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: "var(--color-fg)" }}>{title}</span>
        <span style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>{hint}</span>
      </span>
    </Link>
  );
}

function UserBubble({ m }: { m: ChatMessage }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <div style={{ maxWidth: "80%", background: "var(--color-bg-soft)", border: "1px solid var(--color-border-hairline)", borderRadius: "var(--radius-5)", padding: "8px 12px", fontSize: 14, lineHeight: 1.5, whiteSpace: "pre-wrap" }}>
        {m.content}
      </div>
    </div>
  );
}

function BotMessage({ m, selected, onSelect }: { m: ChatMessage; selected: boolean; onSelect: () => void }) {
  return (
    <div onClick={onSelect} style={{ cursor: "pointer", borderLeft: `2px solid ${selected ? "var(--color-fg)" : "transparent"}`, paddingLeft: 12, marginLeft: -14 }}>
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
