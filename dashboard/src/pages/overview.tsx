import { Link } from "react-router-dom";

import { PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { GatePill } from "@/components/app/stat-card";
import { useResult, type Calibration, type Phase3Summary, type Phase4Summary, type Redundancy } from "@/lib/api";

// Mirrors docs/PHASES.md.
const PHASES = [
  { n: 1, title: "Workload & redundancy", gate: "Enough near-duplicates for a cache, and enough grey-zone mass for Jev." },
  { n: 2, title: "Jev precompute & calibration", gate: "Calibration error δ small on held-out labelled pairs." },
  { n: 3, title: "Simulator & baselines", gate: "M/G/c queues match theory; baselines reproduce expected ordering." },
  { n: 4, title: "Joint drift-plus-penalty policy", gate: "Beats baselines on carbon at equal SLO; false-hit rate ≤ ε + δ." },
  { n: 5, title: "Testbed & dashboard", gate: "Docker replay latency agrees with the simulator." },
];

export function OverviewPage() {
  const { data: r } = useResult<Redundancy>("phase1/redundancy.json");
  const { data: c } = useResult<Calibration>("phase2/calibration.json");
  const { data: s3 } = useResult<Phase3Summary>("phase3/summary.json");
  const { data: s4 } = useResult<Phase4Summary>("phase4/summary.json");
  const gates: Record<number, boolean | null> = {
    1: r ? r.gate1.pass : null,
    2: c ? c.gate2.pass : null,
    3: s3 ? s3.gate3.pass : null,
    4: s4 ? s4.gate4.pass : null,
  };

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Carbon-aware cache routing"
        description="Per request: reuse a semantically cached answer or route to one of 15 nodes across India's five grid zones, cutting carbon and cost while holding a latency SLO and a bound on wrong cached answers."
        actions={
          <Link to="/joint" className="ob-btn ob-btn-primary">
            Phase 4 results
          </Link>
        }
      />
      <WhyBox
        why="This project was built in five stages. Each stage ends with a pass/fail check, which we call a “gate”, so we only build on top of things that were shown to work."
        read="Each row is one stage. A green “Gate passed” means that stage's check succeeded. Click through the sidebar pages for the evidence behind each one."
      />

      <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
        <h3 style={{ marginBottom: 14 }}>Build plan</h3>
        <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          {PHASES.map((p) => (
            <li key={p.n} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              <span
                style={{
                  width: 22,
                  height: 22,
                  flexShrink: 0,
                  borderRadius: 4,
                  background: "var(--color-bg-soft)",
                  border: "1px solid var(--color-border-hairline)",
                  fontSize: 12,
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  color: "var(--color-fg-muted)",
                }}
              >
                {p.n}
              </span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 500, fontSize: 14 }}>{p.title}</div>
                <div style={{ fontSize: 13, color: "var(--color-fg-muted)", marginTop: 2, lineHeight: 1.5 }}>
                  Gate: {p.gate}
                </div>
              </div>
              <GatePill pass={gates[p.n] ?? null} />
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}
