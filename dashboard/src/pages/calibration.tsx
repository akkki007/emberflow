import { CosineVsJevChart, ReliabilityChart } from "@/components/app/calibration-charts";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { KV } from "@/components/app/kv-table";
import { GatePill, StatCard } from "@/components/app/stat-card";
import { pct, useResult, type Calibration } from "@/lib/api";

export function CalibrationPage() {
  const { data: c, error } = useResult<Calibration>("phase2/calibration.json");

  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 2 · Jev" title="Jev calibration" />
        <EmptyState
          title="No phase-2 results yet"
          description="Run the Jev precompute and the calibration step, then reload. See README → Phase 2."
        />
      </>
    );
  }
  if (!c) return null;

  const f = c.at_fixed_precision;
  const cost = Object.values(c.jev_cost);
  const usd = cost.reduce((s, k) => s + k.usd, 0);
  return (
    <>
      <PageHeader
        eyebrow="Phase 2 · Jev"
        title="Jev calibration"
        description={`Is Jev's reuse probability trustworthy enough to bound false hits? Ground truth is ${c.n_labelled.toLocaleString()} labelled QQP pairs, split half for fitting and half for testing. Answered by ${c.models.join(", ")}.`}
        actions={<GatePill pass={c.gate2.pass} />}
      />
      <WhyBox
        why="Our safety promise, “few wrong cached answers”, only holds if Jev's confidence is honest. If Jev says it is 80% sure, it should be right about 80% of the time. We test that on question pairs that humans already labelled as duplicates or not."
        read="On the left chart, points on the dashed diagonal mean honest confidence. On the right, blue dots (true duplicates) should sit high and red dots (not duplicates) low, even where similarity alone can't tell them apart."
      />

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 32 }}>
        <StatCard
          label="Calibration error δ"
          value={c.delta.toFixed(3)}
          hint={`${c.use_isotonic ? "after isotonic" : "raw"} · gate needs ≤ ${c.gate2.thresholds.max_ece}`}
        />
        <StatCard
          label="AUC in grey zone"
          value={c.auc.jev_grey?.toFixed(3) ?? "—"}
          hint={`cosine: ${c.auc.cosine_grey?.toFixed(3) ?? "—"}`}
        />
        <StatCard
          label={`Recall at ${pct(f.precision, 0)} precision`}
          value={pct(f.jev_recall, 0)}
          hint={`cosine: ${pct(f.cosine_recall, 0)} (same false-hit rate as 0.83)`}
        />
        <StatCard label="Precompute cost" value={`$${usd.toFixed(2)}`} hint={`${cost.reduce((s, k) => s + k.calls, 0).toLocaleString()} calls`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 32 }}>
        <ReliabilityChart c={c} />
        <CosineVsJevChart c={c} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
          <h3 style={{ marginBottom: 14 }}>Admission signals</h3>
          <KV
            rows={[
              ["Cacheable (all flags < 0.5)", pct(c.admit.cacheable_share)],
              ["Time-sensitive", pct(c.admit.flag_share.time_sensitive)],
              ["Personal", pct(c.admit.flag_share.personal)],
              ["Creative", pct(c.admit.flag_share.creative)],
              ["Length Score vs output tokens (Spearman)", c.admit.length_spearman_chat.toFixed(3)],
            ]}
          />
        </div>
        <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
          <h3 style={{ marginBottom: 14 }}>Jev cost per call</h3>
          <KV
            rows={Object.entries(c.jev_cost).flatMap(([k, v]) => [
              [`${k}: latency p50 / p95`, `${v.p50_ms.toFixed(0)} / ${v.p95_ms.toFixed(0)} ms`],
              [`${k}: input tokens`, v.mean_input_tokens.toFixed(0)],
            ])}
          />
        </div>
      </div>
    </>
  );
}
