import { ThemeToggle } from "./theme-toggle";

export function AppHeader() {
  return (
    <header
      style={{
        height: 56,
        padding: "0 28px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        borderBottom: "1px solid var(--color-border-hairline)",
        background: "var(--color-bg)",
      }}
    >
      <div style={{ fontSize: 13, color: "var(--color-fg-muted)" }}>
        EDI · Carbon-aware cache routing
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <ThemeToggle />
        <span
          className="ob-pill"
          style={{
            background: "var(--color-status-blue-bg)",
            color: "var(--color-status-blue)",
          }}
        >
          Phase 3
        </span>
      </div>
    </header>
  );
}
