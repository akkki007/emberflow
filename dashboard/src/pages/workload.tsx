import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { NearestNeighbourChart, PairCosineChart } from "@/components/app/cosine-charts";
import { GatePill, StatCard } from "@/components/app/stat-card";
import { pct, useResult, type Redundancy } from "@/lib/api";

export function WorkloadPage() {
  const { data: r, error } = useResult<Redundancy>("phase1/redundancy.json");

  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 1 · Workload" title="Redundancy check" />
        <EmptyState
          title="No phase-1 results yet"
          description="Run the trace build, embedding and redundancy steps, then reload. See README → Phase 1."
        />
      </>
    );
  }
  if (!r) return null;

  const q = r.qqp_pairs;
  return (
    <>
      <PageHeader
        eyebrow="Phase 1 · Workload"
        title="Redundancy check"
        description={`${r.n_requests.toLocaleString()} requests over the simulated trace, ${pct(r.paraphrase_share, 0)} of them QQP paraphrase pairs. Is there enough near-duplicate traffic for a cache, and enough ambiguous traffic for Jev?`}
        actions={<GatePill pass={r.gate1.pass} />}
      />
      <WhyBox
        why="A cache only saves energy if people ask the same things again. Before building anything, we checked how often a question in 20,000 real chat prompts closely matches an earlier one."
        read="Further right means “more similar to a past question”. The grey band is the unclear middle: similar, but maybe not the same question. That band is where we need Jev to decide."
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 32 }}>
        <StatCard
          label={`Neighbour ≥ ${r.config.grey_lo}`}
          value={pct(r.above_grey_lo)}
          hint={`gate needs ≥ ${pct(r.gate1.thresholds.min_above_grey_lo, 0)}`}
        />
        <StatCard
          label={`Grey zone ${r.config.grey_lo}–${r.config.grey_hi}`}
          value={pct(r.grey_zone)}
          hint={`gate needs ≥ ${pct(r.gate1.thresholds.min_grey, 0)}`}
        />
        <StatCard label={`Auto-hit ≥ ${r.config.grey_hi}`} value={pct(r.above_grey_hi)} />
        <StatCard label="Exact repeats" value={pct(r.exact_repeat)} hint="what exact_match can catch" />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 16, marginBottom: 32 }}>
        <NearestNeighbourChart r={r} />
        <PairCosineChart r={r} />
      </div>

      <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
        <h3 style={{ marginBottom: 14 }}>Fixed threshold on labelled pairs</h3>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <tbody>
            {[
              ["Labelled QQP pairs", q.n.toLocaleString()],
              ["Cosine AUC (duplicate vs not)", q.cosine_auc.toFixed(3)],
              [`Precision at cosine ≥ ${r.config.fixed_cosine}`, pct(q.fixed_threshold_precision)],
              [`Recall at cosine ≥ ${r.config.fixed_cosine}`, pct(q.fixed_threshold_recall)],
              ["Pairs in grey zone", pct(q.grey_zone_share)],
              ["Duplicate rate inside grey zone", pct(q.grey_zone_duplicate_rate)],
              ["Embedding model", r.config.embed_model],
            ].map(([k, v]) => (
              <tr key={k} style={{ borderTop: "1px solid var(--color-border-hairline)" }}>
                <td style={{ padding: "9px 0", color: "var(--color-fg-muted)" }}>{k}</td>
                <td style={{ padding: "9px 0", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
