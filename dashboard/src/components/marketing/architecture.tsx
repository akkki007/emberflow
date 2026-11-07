/** Architecture diagram for the landing page. Inline SVG on theme tokens, so it
 *  follows light/dark mode. Top: the live path one chat message takes. Bottom:
 *  the offline loop that produces the paper's results with the same policy code.
 *
 *  Layout rules that keep it legible: every label sits in empty space (never on
 *  a line or box), lines only turn at right angles, and the one unavoidable
 *  crossing (policy link over the return path) carries no label near it. */

type BoxProps = {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  sub?: string;
  accent?: boolean;
};

function Box({ x, y, w, h, title, sub, accent }: BoxProps) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={8}
        fill={accent ? "var(--color-bg-tinted-red)" : "var(--color-bg-elevated)"}
        stroke={accent ? "var(--color-accent)" : "var(--color-border)"} strokeWidth={accent ? 2 : 1} />
      <text x={x + w / 2} y={y + (sub ? h / 2 - 4 : h / 2 + 5)} textAnchor="middle"
        fontSize={14} fontWeight={600} fill="var(--color-fg)">{title}</text>
      {sub && (
        <text x={x + w / 2} y={y + h / 2 + 15} textAnchor="middle" fontSize={11.5} fill="var(--color-fg-muted)">{sub}</text>
      )}
    </g>
  );
}

function Line({ d, dashed }: { d: string; dashed?: boolean }) {
  return (
    <path d={d} fill="none" stroke="var(--color-fg-faint)" strokeWidth={1.5}
      strokeDasharray={dashed ? "5 4" : undefined} markerEnd="url(#ef-arrow)" />
  );
}

function Label({ x, y, children, anchor = "middle" }: {
  x: number;
  y: number;
  children: React.ReactNode;
  anchor?: "start" | "middle" | "end";
}) {
  return <text x={x} y={y} textAnchor={anchor} fontSize={11.5} fill="var(--color-fg-muted)">{children}</text>;
}

const REGIONS = [
  { name: "IN-NO", zone: "North", color: "var(--color-zone-no)" },
  { name: "IN-WE", zone: "West", color: "var(--color-zone-we)" },
  { name: "IN-SO", zone: "South", color: "var(--color-zone-so)" },
  { name: "IN-EA", zone: "East", color: "var(--color-zone-ea)" },
  { name: "IN-NE", zone: "North-East", color: "var(--color-zone-ne)" },
];

// Main row geometry (one place to change spacing).
const ROW_Y = 200;
const ROW_H = 80;
const MID = ROW_Y + ROW_H / 2; // y of the horizontal arrows
const RETURN_Y = 380; // y of the answer-return line

export function ArchitectureDiagram() {
  return (
    <svg viewBox="0 0 1270 640" role="img" aria-labelledby="ef-arch-title ef-arch-desc"
      style={{ width: "100%", height: "auto", display: "block", fontFamily: "var(--font-sans)" }}>
      <title id="ef-arch-title">emberflow architecture</title>
      <desc id="ef-arch-desc">
        A chat message goes to the backend, which checks the semantic cache. The joint policy asks Jev whether a similar
        cached answer is correct, reads live grid carbon from Electricity Maps, and either serves the cached answer or routes
        the request to one of four regions, which call gpt-4o-mini. The answer returns with an eco receipt. Offline, a
        trace, precomputed Jev answers and a simulator run the same policy code to produce the paper's results.
      </desc>
      <defs>
        <marker id="ef-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--color-fg-faint)" />
        </marker>
      </defs>

      <text x={20} y={24} fontSize={12} fontWeight={600} fill="var(--color-accent-text)" letterSpacing="0.06em">LIVE REQUEST PATH</text>

      {/* Inputs above the decision */}
      <Box x={650} y={44} w={160} h={64} title="Jev (TypeSafe)" sub="is the cached answer right?" />
      <Line d={`M730 108 V${ROW_Y - 4}`} />
      <Label x={720} y={148} anchor="end">p(correct)</Label>
      <Label x={720} y={163} anchor="end">grey zone only</Label>

      <Box x={920} y={44} w={260} h={64} title="Electricity Maps API" sub="live gCO₂/kWh · % renewable" />
      <Line d="M1005 108 V161" />
      <Line d={`M920 76 H825 V${ROW_Y - 4}`} dashed />
      <Label x={833} y={148} anchor="start">live</Label>
      <Label x={833} y={163} anchor="start">carbon</Label>

      {/* Main row */}
      <Box x={20} y={ROW_Y} w={150} h={ROW_H} title="Chat UI" sub="user types a prompt" />
      <Box x={220} y={ROW_Y} w={150} h={ROW_H} title="FastAPI backend" sub="streams the answer" />
      <Box x={420} y={ROW_Y} w={170} h={ROW_H} title="Semantic cache" sub="MiniLM embeddings · top-k" />
      <Box x={650} y={ROW_Y} w={190} h={ROW_H} title="Joint policy" sub="drift-plus-penalty" accent />
      <Line d={`M170 ${MID} H216`} />
      <Line d={`M370 ${MID} H416`} />
      <Line d={`M590 ${MID} H646`} />
      <Label x={618} y={MID - 10}>matches</Label>

      {/* Regions */}
      <rect x={920} y={160} width={170} height={162} rx={8} fill="var(--color-bg-soft)" stroke="var(--color-border)" />
      <text x={1005} y={180} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-fg-muted)" letterSpacing="0.04em">ZONES · 3 NODES EACH</text>
      {REGIONS.map((r, i) => (
        <g key={r.name}>
          <rect x={934} y={192 + i * 25} width={10} height={10} rx={2} fill={r.color} />
          <text x={952} y={201 + i * 25} fontSize={12} fontWeight={600} fill="var(--color-fg)">{r.name}</text>
          <text x={1004} y={201 + i * 25} fontSize={11} fill="var(--color-fg-muted)">{r.zone}</text>
        </g>
      ))}
      <Line d={`M840 ${MID} H916`} />
      <Label x={878} y={MID - 10}>route</Label>

      <Box x={1140} y={ROW_Y} w={110} h={ROW_H} title="gpt-4o-mini" sub="OpenAI SDK" />
      <Line d={`M1090 ${MID} H1136`} />

      {/* Return path: answer (routed or cached) back to the user */}
      <Line d={`M1195 ${ROW_Y + ROW_H} V${RETURN_Y} H95 V${ROW_Y + ROW_H + 4}`} />
      <Label x={380} y={RETURN_Y - 10}>streamed answer + eco receipt (CO₂, energy, grid, cost, latency)</Label>
      <Line d={`M700 ${ROW_Y + ROW_H} V${RETURN_Y - 4}`} />
      <Label x={692} y={335} anchor="end">cache hit</Label>

      {/* Offline loop */}
      <rect x={20} y={450} width={1230} height={170} rx={12} fill="none" stroke="var(--color-border)" strokeDasharray="6 5" />
      <text x={40} y={478} fontSize={12} fontWeight={600} fill="var(--color-accent-text)" letterSpacing="0.06em">OFFLINE RESEARCH LOOP · PAPER RESULTS</text>
      <Box x={40} y={510} w={250} h={76} title="Workload trace" sub="20k ShareGPT + QQP prompts" />
      <Box x={340} y={510} w={250} h={76} title="Jev precompute" sub="calibrated p, stored once" />
      <Box x={640} y={510} w={250} h={76} title="SimPy simulator" sub="queues · baselines · oracle" />
      <Box x={940} y={510} w={290} h={76} title="Research dashboard" sub="gates, sweeps, charts" />
      <Line d="M290 548 H336" />
      <Line d="M590 548 H636" />
      <Line d="M890 548 H936" />
      <Line d={`M790 506 V${ROW_Y + ROW_H + 4}`} dashed />
      <Label x={798} y={425} anchor="start">same policy code</Label>
    </svg>
  );
}
