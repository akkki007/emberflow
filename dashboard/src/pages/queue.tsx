import { useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTip, Segmented } from "@/components/app/kv-table";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { useResult, type QueueDebt } from "@/lib/api";

const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };
const hourLabel = (h: number) => `Day ${Math.floor(h / 24) + 1} ${String(h % 24).padStart(2, "0")}:00`;

function DebtChart({ title, description, hours, mean, max, color }: {
  title: string;
  description: string;
  hours: number[];
  mean: number[];
  max: number[];
  color: string;
}) {
  const data = hours.map((h, i) => ({ h, mean: mean[i], max: max[i] }));
  return (
    <div className="ob-card-flat" style={{ padding: "22px 24px" }}>
      <h3 style={{ marginBottom: 4 }}>{title}</h3>
      <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 12, lineHeight: 1.5 }}>{description}</p>
      <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, height: 2, background: color }} />hourly mean</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 14, borderTop: `2px dashed ${color}`, opacity: 0.6 }} />hourly max</span>
      </div>
      <div style={{ height: 240, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ right: 16 }}>
            <CartesianGrid vertical={false} stroke="var(--color-border-hairline)" />
            <XAxis dataKey="h" type="number" domain={[0, hours[hours.length - 1]]} ticks={hours.filter((h) => h % 12 === 0)}
              tickFormatter={(h) => (h % 24 === 0 ? `Day ${h / 24 + 1}` : "12:00")} tick={AXIS} tickLine={false}
              axisLine={{ stroke: "var(--color-border)" }} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} />
            <Tooltip cursor={{ stroke: "var(--color-border-strong)" }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <ChartTip title={hourLabel((payload[0].payload as { h: number }).h)}
                    rows={[["mean", Number(payload[0].payload.mean).toFixed(3), color], ["max", Number(payload[0].payload.max).toFixed(3)]]} />
                ) : null
              } />
            <Line dataKey="max" stroke={color} strokeOpacity={0.55} strokeDasharray="4 3" strokeWidth={1.5} dot={false} isAnimationActive={false} />
            <Line dataKey="mean" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

export function QueuePage() {
  const { data: q, error } = useResult<QueueDebt>("phase4/queue_debt.json");
  const [policy, setPolicy] = useState("joint");
  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 4 · Dynamics" title="Queue debt" />
        <EmptyState title="No phase-4 results yet" description="Run `uv run python -m sim.phase4`, then reload." />
      </>
    );
  }
  if (!q) return null;
  const d = q[policy] ?? q[Object.keys(q)[0]];
  return (
    <>
      <PageHeader
        eyebrow="Phase 4 · Dynamics"
        title="Queue debt"
        description="The two virtual queues that enforce the constraints. When a debt builds up, the policy gets pickier about doubtful cache hits (Q) or faster about routing (Z), then pays it back."
        actions={<Segmented value={policy} options={Object.keys(q)} onChange={setPolicy} />}
      />
      <WhyBox
        why="The policy keeps its promises using two running “debts”. If it recently took risky cache hits (Q) or was slow (Z), that debt rises and it plays safe until the debt is paid back. This page shows those debts over time."
        read="Flat lines near zero mean the policy is comfortably within its promises. Spikes show moments of pressure, such as busy hours, followed by recovery."
      />
      <div style={{ display: "grid", gap: 16 }}>
        <DebtChart title="Q · false-hit debt" description="Grows by 1 − p on every cache hit, drains by ε on every request."
          hours={d.hours} mean={d.Q_mean} max={d.Q_max} color="var(--color-series-2)" />
        <DebtChart title="Z · latency debt" description="In SLO units: grows by how far each request's time to first token overshoots the SLO."
          hours={d.hours} mean={d.Z_mean} max={d.Z_max} color="var(--color-series-1)" />
      </div>
    </>
  );
}
