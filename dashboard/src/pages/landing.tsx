import { Link } from "react-router-dom";
import { ArrowRight, Gauge, Leaf, Network, Route, ShieldCheck, Sparkles } from "lucide-react";

import { ArchitectureDiagram } from "@/components/marketing/architecture";
import { Footer } from "@/components/marketing/footer";
import { Eyebrow, Section } from "@/components/marketing/section";
import { TopNav } from "@/components/marketing/top-nav";
import { pct, REGION_COLOR, useResult, type Calibration, type Phase4Summary } from "@/lib/api";

export function LandingPage() {
  const { data: s4 } = useResult<Phase4Summary>("phase4/summary.json");
  const { data: cal } = useResult<Calibration>("phase2/calibration.json");

  const results = [
    {
      value: s4 ? `−${pct(s4.gate4.carbon_cut_vs_best_baseline, 0)}` : "—",
      label: "carbon vs the best baseline",
      body: s4 ? `${s4.runs.joint.carbon_g_per_1k.toFixed(1)} vs ${s4.runs[s4.gate4.best_baseline].carbon_g_per_1k.toFixed(1)} g CO₂ per 1,000 answers, same latency target.` : "",
    },
    {
      value: cal ? pct(cal.at_fixed_precision.jev_recall, 0) : "—",
      label: "of true repeats reused",
      body: cal ? `Jev catches ${pct(cal.at_fixed_precision.jev_recall, 0)} of real duplicates at the same error rate where a fixed cosine threshold catches ${pct(cal.at_fixed_precision.cosine_recall, 0)}.` : "",
    },
    {
      value: cal ? cal.delta.toFixed(3) : "—",
      label: "calibration error δ",
      body: "When Jev says 80% sure, it is right about 80% of the time, so the false-answer bound actually holds.",
    },
    {
      value: s4 ? pct(s4.runs.joint.labelled_wrong_per_request, 2) : "—",
      label: "wrong cached answers",
      body: s4 ? `Share of all answers, measured on labelled pairs. Allowed: ${pct(s4.gate4.epsilon + s4.gate4.delta, 1)}.` : "",
    },
  ];

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <TopNav />
      <main style={{ flex: 1 }}>
        {/* Hero */}
        <Section padY={96}>
          <div style={{ textAlign: "center", maxWidth: 780, margin: "0 auto" }}>
            <Eyebrow>EDI · Carbon-aware cache routing</Eyebrow>
            <h1 style={{ fontSize: 64, lineHeight: 1.05, letterSpacing: "-0.025em", margin: "14px 0 22px" }}>
              Same answers.
              <br />
              Less carbon.
            </h1>
            <p style={{ fontSize: 18, color: "var(--color-fg-muted)", maxWidth: 600, margin: "0 auto 28px", lineHeight: 1.55 }}>
              Every AI answer costs electricity, and the grid it runs on decides how much CO₂ that is. emberflow reuses
              answers it can trust and sends the rest to the cleanest region that still replies fast.
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              <Link to="/chat" className="ob-btn ob-btn-primary" style={{ height: 40, padding: "0 18px", fontSize: 14 }}>
                Try the chat demo
              </Link>
              <Link to="/overview" className="ob-btn ob-btn-secondary" style={{ height: 40, padding: "0 18px", fontSize: 14 }}>
                See the research
              </Link>
            </div>
            <div style={{ marginTop: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
              Live grid data from Electricity Maps · answers by gpt-4o-mini · reuse checked by Jev
            </div>
          </div>

          <HeroMock />
        </Section>

        {/* Introduction / how it works */}
        <Section padY={96} bg="var(--color-bg-soft)" id="how-it-works">
          <div style={{ textAlign: "center", marginBottom: 56 }}>
            <Eyebrow>How it works</Eyebrow>
            <h2 style={{ marginTop: 12, marginBottom: 12 }}>Reuse. Verify. Route.</h2>
            <p style={{ fontSize: 16, color: "var(--color-fg-muted)", maxWidth: 600, margin: "0 auto", lineHeight: 1.55 }}>
              Many questions people ask an AI have been asked before in other words. Answering them again wastes energy,
              but reusing the wrong answer is worse. We make that call per message.
            </p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24 }}>
            {STEPS.map((step, i) => (
              <div key={step.title} className="ob-card-flat" style={{ padding: "28px 26px" }}>
                <div
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 4,
                    background: "var(--color-accent)",
                    color: "var(--color-fg-onaccent)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 600,
                    fontSize: 13,
                    marginBottom: 18,
                  }}
                >
                  {i + 1}
                </div>
                <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 8, color: "var(--color-fg-display)" }}>{step.title}</div>
                <p style={{ fontSize: 14, color: "var(--color-fg-muted)", lineHeight: 1.55 }}>{step.body}</p>
              </div>
            ))}
          </div>
        </Section>

        {/* Features */}
        <Section padY={96} id="features">
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: 56, alignItems: "start" }}>
            <div style={{ position: "sticky", top: 96 }}>
              <Eyebrow>Main features</Eyebrow>
              <h2 style={{ marginTop: 12, marginBottom: 16 }}>Built to be measured, not just claimed.</h2>
              <p style={{ fontSize: 16, color: "var(--color-fg-muted)", marginBottom: 20, maxWidth: 420, lineHeight: 1.6 }}>
                The same decision logic runs in the live chat and in a simulator that replays 20,000 real prompts, so
                every number on this page comes from a test we can rerun.
              </p>
              <Link to="/joint" className="ob-btn ob-btn-secondary">
                Read the results <ArrowRight size={14} />
              </Link>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              {FEATURES.map(({ Icon, title, body }) => (
                <div key={title} className="ob-card-flat" style={{ padding: "22px 22px" }}>
                  <div
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 6,
                      background: "var(--color-bg-soft)",
                      border: "1px solid var(--color-border-hairline)",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      marginBottom: 14,
                    }}
                  >
                    <Icon size={16} strokeWidth={1.75} />
                  </div>
                  <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6, color: "var(--color-fg-display)" }}>{title}</div>
                  <p style={{ fontSize: 13.5, color: "var(--color-fg-muted)", lineHeight: 1.55 }}>{body}</p>
                </div>
              ))}
            </div>
          </div>
        </Section>

        {/* Architecture */}
        <Section padY={96} bg="var(--color-bg-soft)" id="architecture">
          <div style={{ textAlign: "center", marginBottom: 40 }}>
            <Eyebrow>Architecture</Eyebrow>
            <h2 style={{ marginTop: 12, marginBottom: 12 }}>One decision, two places it runs.</h2>
            <p style={{ fontSize: 16, color: "var(--color-fg-muted)", maxWidth: 640, margin: "0 auto", lineHeight: 1.55 }}>
              The top half is what happens to one chat message. The bottom half is how we test the same policy on
              thousands of messages before trusting it live.
            </p>
          </div>
          <div className="ob-card-flat" style={{ padding: "28px 28px 20px", boxShadow: "var(--shadow-2)" }}>
            <ArchitectureDiagram />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, marginTop: 16 }}>
            {ARCH_NOTES.map((n) => (
              <div key={n.title} style={{ fontSize: 13, color: "var(--color-fg-muted)", lineHeight: 1.55 }}>
                <span style={{ fontWeight: 600, color: "var(--color-fg)" }}>{n.title}. </span>
                {n.body}
              </div>
            ))}
          </div>
        </Section>

        {/* Results */}
        <Section padY={96} id="results">
          <div style={{ textAlign: "center", marginBottom: 48 }}>
            <Eyebrow>Results so far</Eyebrow>
            <h2 style={{ marginTop: 12 }}>What the experiments show.</h2>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
            {results.map((r) => (
              <div key={r.label} className="ob-card-flat" style={{ padding: "24px 22px" }}>
                <div style={{ fontSize: 34, fontWeight: 600, fontFamily: "var(--font-display)", color: "var(--color-fg-display)", letterSpacing: "-0.01em" }}>
                  {r.value}
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "var(--color-fg)", margin: "4px 0 10px" }}>{r.label}</div>
                <p style={{ fontSize: 13, color: "var(--color-fg-muted)", lineHeight: 1.5 }}>{r.body}</p>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 12, color: "var(--color-fg-faint)", textAlign: "center", marginTop: 18 }}>
            Simulated on a 20,000-prompt trace with a 400 ms average time-to-first-token target. Carbon traces in the simulator are
            synthetic; the chat demo uses live grid data.
          </p>
        </Section>

        {/* Final CTA */}
        <Section padY={96} bg="var(--color-bg-soft)">
          <div style={{ textAlign: "center" }}>
            <h2 style={{ marginBottom: 22 }}>Ask it something.</h2>
            <Link to="/chat" className="ob-btn ob-btn-primary" style={{ height: 42, padding: "0 22px", fontSize: 15 }}>
              Open the chat demo
            </Link>
            <div style={{ marginTop: 14, fontSize: 13, color: "var(--color-fg-muted)" }}>
              Ask a question, then ask it again in different words, and watch the eco receipt.
            </div>
          </div>
        </Section>
      </main>
      <Footer />
    </div>
  );
}

/** Static preview of the chat: numbers are from a real run of the demo. */
function HeroMock() {
  return (
    <div
      style={{
        marginTop: 72,
        background: "var(--color-bg-elevated)",
        borderRadius: 12,
        border: "1px solid var(--color-border-hairline)",
        boxShadow: "var(--shadow-3)",
        display: "grid",
        gridTemplateColumns: "1fr 260px",
        overflow: "hidden",
        minHeight: 380,
        textAlign: "left",
      }}
    >
      <div style={{ padding: "32px 40px", display: "flex", flexDirection: "column", gap: 18 }}>
        <div style={{ alignSelf: "flex-end", background: "var(--color-bg-soft)", border: "1px solid var(--color-border-hairline)", borderRadius: 12, padding: "9px 14px", fontSize: 14 }}>
          How do I reverse a string in Python?
        </div>
        <div>
          <span className="ob-pill" style={{ color: "var(--color-status-blue)", background: "var(--color-status-blue-bg)" }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: REGION_COLOR["IN-SO"] }} />
            Routed to so-2 · Hyderabad · Jev rejected the cached "reverse a list" answer (p 0.43)
          </span>
          <p style={{ fontSize: 14, color: "var(--color-fg)", margin: "12px 0", lineHeight: 1.6 }}>
            Use slicing: <code style={{ fontFamily: "var(--font-mono)", fontSize: 13, background: "var(--color-nav-active-bg)", padding: "1px 5px", borderRadius: 3 }}>text[::-1]</code> returns
            the string reversed. You can also use <code style={{ fontFamily: "var(--font-mono)", fontSize: 13, background: "var(--color-nav-active-bg)", padding: "1px 5px", borderRadius: 3 }}>"".join(reversed(text))</code>…
          </p>
          <div className="ob-card-flat" style={{ padding: "12px 14px", background: "var(--color-bg-soft)", display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
            {[
              ["Grid", "412 g/kWh", "IN-SO"],
              ["CO₂", "118 mg", "estimated"],
              ["Saved", "64 mg", "vs fastest route"],
              ["First token", "2.0 s", "gpt-4o-mini"],
            ].map(([k, v, h]) => (
              <div key={k}>
                <div style={{ fontSize: 11, color: "var(--color-fg-faint)" }}>{k}</div>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{v}</div>
                <div style={{ fontSize: 11, color: "var(--color-fg-muted)" }}>{h}</div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ alignSelf: "flex-end", background: "var(--color-bg-soft)", border: "1px solid var(--color-border-hairline)", borderRadius: 12, padding: "9px 14px", fontSize: 14 }}>
          Explain why the sky looks blue during the day
        </div>
        <span className="ob-pill" style={{ alignSelf: "flex-start", color: "var(--color-status-green)", background: "var(--color-status-green-bg)" }}>
          ⚡ Cache hit verified by Jev · p 0.94 · 404 ms
        </span>
      </div>
      <div style={{ background: "var(--color-bg-soft)", padding: "24px 18px", borderLeft: "1px solid var(--color-border-hairline)", fontSize: 13 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: "var(--color-fg-muted)", letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 14 }}>
          Grid right now
        </div>
        {[
          ["North", "IN-NO", 561],
          ["West", "IN-WE", 642],
          ["South", "IN-SO", 412],
          ["East", "IN-EA", 760],
          ["North-East", "IN-NE", 305],
        ].map(([n, z, v]) => (
          <div key={n as string} style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
                <span style={{ width: 8, height: 8, borderRadius: 2, background: REGION_COLOR[z as string] }} />
                {n} <span style={{ color: "var(--color-fg-faint)", fontWeight: 400 }}>{z}</span>
              </span>
              <span style={{ fontWeight: 600 }}>{v}</span>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: "var(--color-nav-active-bg)" }}>
              <div style={{ width: `${((v as number) / 800) * 100}%`, height: "100%", borderRadius: 3, background: REGION_COLOR[z as string] }} />
            </div>
          </div>
        ))}
        <div style={{ fontSize: 11, color: "var(--color-fg-faint)", lineHeight: 1.45 }}>Illustrative gCO₂/kWh; the live page reads Electricity Maps</div>
      </div>
    </div>
  );
}

const STEPS = [
  {
    title: "Check the cache",
    body: "The new question is compared with past ones by meaning, not exact words. If a near-identical question was answered, that answer is a candidate.",
  },
  {
    title: "Ask Jev when unsure",
    body: "Similar is not the same: 'reverse a list' and 'reverse a string' look alike but need different answers. Jev gives a calibrated probability the old answer is right.",
  },
  {
    title: "Route to a clean grid",
    body: "If the old answer won't do, the request goes to the region whose electricity is cleanest right now, as long as the reply stays fast enough.",
  },
];

const FEATURES = [
  {
    Icon: ShieldCheck,
    title: "Verified reuse",
    body: "A semantic cache with a Jev check on borderline matches. Catches look-alike questions that a similarity threshold would wrongly reuse.",
  },
  {
    Icon: Leaf,
    title: "Live carbon-aware routing",
    body: "Reads carbon intensity and renewable share for India's five grid zones from Electricity Maps, and stores an hourly history.",
  },
  {
    Icon: Sparkles,
    title: "One joint decision",
    body: "Cache and routing are decided together with drift-plus-penalty, keeping a long-run budget on wrong answers and on average latency.",
  },
  {
    Icon: Gauge,
    title: "Eco receipt on every answer",
    body: "Each reply shows where it was served, the grid's CO₂ per kWh, estimated energy and CO₂, cost, speed, and CO₂ saved.",
  },
  {
    Icon: Network,
    title: "Simulator with real queues",
    body: "A discrete-event simulator replays 20,000 real prompts through queueing servers, checked against queueing theory within 2%.",
  },
  {
    Icon: Route,
    title: "Honest baselines",
    body: "Compared against five simpler strategies and a hindsight lower bound, with every trade-off swept and shown on the dashboard.",
  },
];

const ARCH_NOTES = [
  { title: "Semantic cache", body: "Stores past answers with an embedding of the question, so a reworded question finds its match." },
  { title: "Jev", body: "TypeSafe's decision model. It returns a probability, not text, and is only called when the match is borderline." },
  { title: "Regions are simulated", body: "All four regions call the same model; each adds its network delay and is charged its zone's live carbon." },
];
