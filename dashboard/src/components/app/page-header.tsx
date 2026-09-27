import type { ReactNode } from "react";

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
};

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: PageHeaderProps) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-end",
        justifyContent: "space-between",
        gap: 24,
        marginBottom: 28,
        paddingBottom: 18,
        borderBottom: "1px solid var(--color-border-hairline)",
      }}
    >
      <div style={{ minWidth: 0 }}>
        {eyebrow && (
          <div
            className="ob-eyebrow"
            style={{ marginBottom: 6, fontSize: 11 }}
          >
            {eyebrow}
          </div>
        )}
        <h1
          style={{
            fontSize: 30,
            lineHeight: 1.15,
            color: "var(--color-fg-display)",
            letterSpacing: "-0.015em",
            marginBottom: description ? 6 : 0,
          }}
        >
          {title}
        </h1>
        {description && (
          <p
            style={{
              fontSize: 14,
              color: "var(--color-fg-muted)",
              maxWidth: 600,
              lineHeight: 1.55,
            }}
          >
            {description}
          </p>
        )}
      </div>
      {actions && <div style={{ display: "flex", gap: 8 }}>{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  cta,
}: {
  title: string;
  description: string;
  cta?: ReactNode;
}) {
  return (
    <div
      className="ob-card-flat"
      style={{
        padding: "56px 32px",
        textAlign: "center",
        background: "var(--color-bg-soft)",
        border: "1px dashed var(--color-border)",
      }}
    >
      <div
        style={{
          fontSize: 18,
          fontWeight: 600,
          color: "var(--color-fg)",
          marginBottom: 6,
        }}
      >
        {title}
      </div>
      <p
        style={{
          fontSize: 14,
          color: "var(--color-fg-muted)",
          maxWidth: 460,
          margin: "0 auto 20px",
          lineHeight: 1.55,
        }}
      >
        {description}
      </p>
      {cta && <div style={{ display: "inline-flex", gap: 8 }}>{cta}</div>}
    </div>
  );
}
