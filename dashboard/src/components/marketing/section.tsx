import type { CSSProperties, ReactNode } from "react";

type SectionProps = {
  children: ReactNode;
  bg?: string;
  padY?: number;
  id?: string;
  style?: CSSProperties;
};

export function Section({ children, bg, padY = 96, id, style }: SectionProps) {
  return (
    <section
      id={id}
      style={{
        background: bg ?? "transparent",
        padding: `${padY}px 32px`,
        ...style,
      }}
    >
      <div style={{ maxWidth: 1100, margin: "0 auto" }}>{children}</div>
    </section>
  );
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <div className="ob-eyebrow">{children}</div>;
}
