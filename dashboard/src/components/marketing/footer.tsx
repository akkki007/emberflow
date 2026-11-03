import { Link } from "react-router-dom";

import { Logo } from "@/components/brand/logo";

const COLUMNS: Array<{ title: string; items: Array<{ label: string; href: string }> }> = [
  {
    title: "Product",
    items: [
      { label: "Chat demo", href: "/chat" },
      { label: "Dashboard", href: "/overview" },
      { label: "Joint policy", href: "/joint" },
    ],
  },
  {
    title: "Research",
    items: [
      { label: "Workload", href: "/workload" },
      { label: "Jev calibration", href: "/calibration" },
      { label: "Sweep explorer", href: "/sweep" },
    ],
  },
  {
    title: "Project",
    items: [
      { label: "GitHub", href: "https://github.com/akkki007/emberflow" },
      { label: "Build plan", href: "https://github.com/akkki007/emberflow/blob/main/docs/PHASES.md" },
    ],
  },
];

export function Footer() {
  return (
    <footer
      style={{
        borderTop: "1px solid var(--color-border-hairline)",
        padding: "56px 32px 40px",
        background: "var(--color-bg)",
      }}
    >
      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          display: "grid",
          gridTemplateColumns: "1.4fr 1fr 1fr 1fr",
          gap: 32,
        }}
      >
        <div>
          <Logo size={22} withWordmark />
          <p
            style={{
              marginTop: 14,
              fontSize: 13,
              color: "var(--color-fg-muted)",
              maxWidth: 280,
              lineHeight: 1.55,
            }}
          >
            Carbon-aware caching and routing for AI answers. Reuse what is right, route the rest to the cleanest grid.
          </p>
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: "var(--color-fg)", marginBottom: 4 }}>{col.title}</div>
            {col.items.map((item) =>
              item.href.startsWith("http") ? (
                <a key={item.label} href={item.href} target="_blank" rel="noreferrer" style={{ fontSize: 13, color: "var(--color-fg-muted)" }}>
                  {item.label}
                </a>
              ) : (
                <Link key={item.label} to={item.href} style={{ fontSize: 13, color: "var(--color-fg-muted)" }}>
                  {item.label}
                </Link>
              ),
            )}
          </div>
        ))}
      </div>
      <div
        style={{
          maxWidth: 1100,
          margin: "40px auto 0",
          display: "flex",
          justifyContent: "space-between",
          fontSize: 12,
          color: "var(--color-fg-muted)",
        }}
      >
        <span>EDI project · regions are simulated; grid data is live from Electricity Maps.</span>
        <span>© 2026 emberflow</span>
      </div>
    </footer>
  );
}
