export function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="ob-card-flat" style={{ padding: "18px 20px" }}>
      <div style={{ fontSize: 12, color: "var(--color-fg-muted)", marginBottom: 6 }}>{label}</div>
      <div
        style={{
          fontSize: 26,
          fontWeight: 600,
          color: "var(--color-fg-display)",
          fontFamily: "var(--font-display)",
          letterSpacing: "-0.01em",
        }}
      >
        {value}
      </div>
      {hint && (
        <div style={{ fontSize: 12, color: "var(--color-fg-faint)", marginTop: 4, lineHeight: 1.45 }}>
          {hint}
        </div>
      )}
    </div>
  );
}

export function GatePill({ pass }: { pass: boolean | null }) {
  const [fg, bg, text] =
    pass == null
      ? ["var(--color-status-gray)", "var(--color-status-gray-bg)", "Not run"]
      : pass
        ? ["var(--color-status-green)", "var(--color-status-green-bg)", "✓ Gate passed"]
        : ["var(--color-status-red)", "var(--color-status-red-bg)", "✕ Gate failed"];
  return (
    <span className="ob-pill" style={{ color: fg, background: bg }}>
      {text}
    </span>
  );
}
