import type { ReactNode } from "react";
import { Lightbulb } from "lucide-react";

/** Plain-language intro at the top of each dashboard page: why the page exists
 *  and how to read it, for readers who haven't followed the build. */
export function WhyBox({ why, read }: { why: ReactNode; read: ReactNode }) {
  return (
    <div
      className="ob-card-flat"
      style={{
        display: "grid",
        gridTemplateColumns: "auto 1fr",
        gap: 14,
        padding: "16px 18px",
        marginBottom: 28,
        background: "var(--color-bg-soft)",
      }}
    >
      <div
        style={{
          width: 30,
          height: 30,
          borderRadius: 6,
          background: "var(--color-bg-tinted-yellow)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: "var(--color-status-yellow)",
        }}
      >
        <Lightbulb size={16} strokeWidth={2} />
      </div>
      <div style={{ fontSize: 14, lineHeight: 1.6, color: "var(--color-fg)" }}>
        <div style={{ fontWeight: 600, marginBottom: 2 }}>Why this page is here</div>
        <p style={{ margin: "0 0 8px", color: "var(--color-fg)" }}>{why}</p>
        <div style={{ fontWeight: 600, marginBottom: 2 }}>How to read it</div>
        <p style={{ margin: 0, color: "var(--color-fg-muted)" }}>{read}</p>
      </div>
    </div>
  );
}
