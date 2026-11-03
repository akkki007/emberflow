import { useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTip } from "@/components/app/kv-table";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { WhyBox } from "@/components/app/why-box";
import { StatCard } from "@/components/app/stat-card";
import { pct, useResult, type Phase4Summary, type Sweep } from "@/lib/api";

const AXIS = { fontSize: 12, fill: "var(--color-fg-muted)" };
const HILITE = "var(--color-region-pl)";
const FADED = "var(--color-border-strong)";

function Slider({ label, values, index, onChange, format }: {
  label: string;
  values: number[];
  index: number;
  onChange: (i: number) => void;
  format: (v: number) => string;
}) {
  return (
    <div style={{ flex: 1, minWidth: 220 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 6 }}>
        <span style={{ fontWeight: 600 }}>{label}</span>
        <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{format(values[index])}</span>
      </div>
      <input type="range" min={0} max={values.length - 1} step={1} value={index} onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label} style={{ width: "100%", accentColor: "var(--color-accent)" }} />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--color-fg-faint)" }}>
        {values.map((v) => <span key={v}>{format(v)}</span>)}
      </div>
    </div>
  );
}

export function SweepPage() {
  const { data: sw, error } = useResult<Sweep>("phase4/sweep.json");
  const { data: s4 } = useResult<Phase4Summary>("phase4/summary.json");
  const [vi, setVi] = useState(3);
  const [ei, setEi] = useState(1);

  if (error) {
    return (
      <>
        <PageHeader eyebrow="Phase 4 · Sweeps" title="Sweep explorer" />
        <EmptyState title="No sweep yet" description="Run `uv run python -m sim.phase4`, then reload." />
      </>
    );
  }
  if (!sw) return null;

  const V = sw.V_grid[vi];
  const eps = sw.eps_grid[ei];
  const pt = sw.v_eps.find((p) => p.V === V && p.epsilon === eps)!;
  const delta = s4?.gate4.delta ?? 0;
  const base = s4?.runs[s4.gate4.best_baseline];
  const byV = sw.V_grid.map((v) => ({
    V: v,
    ...Object.fromEntries(sw.eps_grid.flatMap((e) => {
      const p = sw.v_eps.find((q) => q.V === v && q.epsilon === e)!;
      return [[`c${e}`, p.carbon_g_per_1k], [`w${e}`, p.believed_wrong_per_request]];
    })),
  }));
  const tip = (unit: (v: number) => string, prefix: string) =>
    ({ active, payload }: { active?: boolean; payload?: readonly { dataKey?: unknown; value?: unknown; payload?: { V: number } }[] }) =>
      active && payload?.length ? (
        <ChartTip title={`V = ${payload[0].payload?.V}`}
          rows={payload.map((p) => [`ε = ${String(p.dataKey).slice(prefix.length)}`, unit(Number(p.value)),
            String(p.dataKey) === `${prefix}${eps}` ? HILITE : FADED])} />
      ) : null;

  return (
    <>
      <PageHeader
        eyebrow="Phase 4 · Sweeps"
        title="Sweep explorer"
        description="V trades carbon against how fast the false-hit and latency debts are paid back; ε is the share of all answers allowed to be wrong cached answers. Pick a point."
      />
      <WhyBox
        why="Our policy has two dials. V sets how much we care about carbon compared with keeping our promises. ε sets how many wrong cached answers we are willing to allow. This page lets you turn both dials."
        read="Move the sliders and read the cards. The orange line is your chosen ε; grey lines are the others. Turning V up saves carbon but makes the policy take more risks and respond more slowly."
      />

      <div className="ob-card-flat" style={{ padding: "18px 22px", marginBottom: 16, display: "flex", gap: 32, flexWrap: "wrap" }}>
        <Slider label="V" values={sw.V_grid} index={vi} onChange={setVi} format={(v) => String(v)} />
        <Slider label="ε" values={sw.eps_grid} index={ei} onChange={setEi} format={(v) => `${(v * 100).toFixed(1)}%`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16, marginBottom: 16 }}>
        <StatCard label="Carbon" value={`${pt.carbon_g_per_1k.toFixed(1)} g/1k`}
          hint={base ? `${base.policy}: ${base.carbon_g_per_1k.toFixed(1)}` : undefined} />
        <StatCard label="Wrong answers / request" value={pct(pt.believed_wrong_per_request, 2)}
          hint={`${pt.believed_wrong_per_request <= eps ? "within" : "over"} ε · bound ε+δ ${pct(eps + delta, 1)}`} />
        <StatCard label="TTFT mean / p95" value={`${pt.ttft_mean_ms.toFixed(0)} ms`} hint={`p95 ${pt.ttft_p95_ms.toFixed(0)} ms`} />
        <StatCard label="Hit rate" value={pct(pt.hit_rate)} hint={`$${pt.cost_usd_per_1k.toFixed(3)} / 1k`} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
        {[
          { title: "Carbon vs V", desc: "Higher V weighs carbon more against the debts. Dashed: best baseline.", prefix: "c",
            fmt: (v: number) => `${v.toFixed(1)} g/1k`, ref: base?.carbon_g_per_1k, refLabel: base?.policy },
          { title: "Wrong answers vs V", desc: "Policy's calibrated belief. Dashed: the selected ε; the bound is ε + δ.", prefix: "w",
            fmt: (v: number) => pct(v, 2), ref: eps, refLabel: "ε" },
        ].map((c) => (
          <div key={c.title} className="ob-card-flat" style={{ padding: "22px 24px" }}>
            <h3 style={{ marginBottom: 4 }}>{c.title}</h3>
            <p style={{ fontSize: 13, color: "var(--color-fg-muted)", marginBottom: 12 }}>{c.desc}</p>
            <div style={{ display: "flex", gap: 14, fontSize: 12, color: "var(--color-fg-muted)" }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: HILITE }} />ε = {(eps * 100).toFixed(1)}%</span>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 10, borderRadius: 2, background: FADED }} />other ε</span>
            </div>
            <div style={{ height: 260, marginTop: 12 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={byV} margin={{ right: 16, bottom: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--color-border-hairline)" />
                  <XAxis dataKey="V" type="category" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--color-border)" }} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={48}
                    tickFormatter={(v) => (c.prefix === "w" ? `${(v * 100).toFixed(1)}%` : String(v))} />
                  {c.ref !== undefined && (
                    <ReferenceLine y={c.ref} stroke="var(--color-fg-faint)" strokeDasharray="4 3"
                      label={{ value: c.refLabel, position: "insideTopRight", fontSize: 11, fill: "var(--color-fg-muted)" }} />
                  )}
                  <Tooltip cursor={{ stroke: "var(--color-border-strong)" }} content={tip(c.fmt, c.prefix)} />
                  {sw.eps_grid.filter((e) => e !== eps).map((e) => (
                    <Line key={e} dataKey={`${c.prefix}${e}`} stroke={FADED} strokeWidth={1.5} dot={false} isAnimationActive={false} />
                  ))}
                  <Line dataKey={`${c.prefix}${eps}`} stroke={HILITE} strokeWidth={2.5} isAnimationActive={false}
                    dot={(p: { cx?: number; cy?: number; index?: number }) => (
                      <circle key={p.index} cx={p.cx} cy={p.cy} r={p.index === vi ? 6 : 3.5} fill={HILITE}
                        stroke="var(--color-bg-elevated)" strokeWidth={2} />
                    )} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
