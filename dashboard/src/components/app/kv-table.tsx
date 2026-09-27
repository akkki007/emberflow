export function KV({ rows }: { rows: [string, string][] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} style={{ borderTop: "1px solid var(--color-border-hairline)" }}>
            <td style={{ padding: "9px 0", color: "var(--color-fg-muted)" }}>{k}</td>
            <td style={{ padding: "9px 0", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ChartTip({ title, rows }: { title?: string; rows: [string, string, string?][] }) {
  return (
    <div
      style={{
        background: "var(--color-bg-elevated)",
        boxShadow: "var(--shadow-popover)",
        borderRadius: "var(--radius-3)",
        padding: "8px 10px",
        fontSize: 12,
        color: "var(--color-fg)",
        minWidth: 150,
      }}
    >
      {title && <div style={{ color: "var(--color-fg-muted)", marginBottom: 4 }}>{title}</div>}
      {rows.map(([k, v, color]) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--color-fg-muted)" }}>
            {color && <span style={{ width: 8, height: 8, borderRadius: 2, background: color }} />}
            {k}
          </span>
          <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 500 }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T;
  options: T[];
  onChange: (v: T) => void;
}) {
  return (
    <div style={{ display: "inline-flex", gap: 2, padding: 2, borderRadius: "var(--radius-2)", background: "var(--color-nav-active-bg)" }}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className="ob-btn"
          style={{
            height: 26,
            padding: "0 10px",
            fontSize: 13,
            background: o === value ? "var(--color-bg-elevated)" : "transparent",
            color: o === value ? "var(--color-fg)" : "var(--color-fg-muted)",
            boxShadow: o === value ? "var(--shadow-1)" : "none",
          }}
        >
          {o}
        </button>
      ))}
    </div>
  );
}
