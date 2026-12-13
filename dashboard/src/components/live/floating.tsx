import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronUp, GripHorizontal } from "lucide-react";

/**
 * A panel that floats over the map: drag it by its title bar, collapse it to the bar.
 * `at` places it inside the nearest positioned parent (top/left/right/bottom).
 */
export function Floating({ title, hint, at, width = 280, maxHeight, children, defaultOpen = true }: {
  title: string; hint?: ReactNode; at: CSSProperties; width?: number; maxHeight?: number | string; children: ReactNode; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  return (
    <div className="ob-card" style={{
      position: "absolute", ...at, width, zIndex: 3, transform: `translate(${off.x}px, ${off.y}px)`,
      boxShadow: "var(--shadow-popover)", background: "color-mix(in srgb, var(--color-bg-elevated) 94%, transparent)",
      backdropFilter: "blur(6px)", display: "flex", flexDirection: "column", maxHeight: open ? maxHeight : undefined, overflow: "hidden",
    }}>
      <div
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, ox: off.x, oy: off.y };
        }}
        onPointerMove={(e) => { const d = drag.current; if (d) setOff({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y }); }}
        onPointerUp={() => { drag.current = null; }}
        style={{ display: "flex", alignItems: "center", gap: 8, padding: "7px 10px", cursor: "grab", userSelect: "none", touchAction: "none",
          borderBottom: open ? "1px solid var(--color-border-hairline)" : "none" }}>
        <GripHorizontal size={13} style={{ color: "var(--color-fg-faint)", flexShrink: 0 }} />
        <span style={{ fontSize: 12, fontWeight: 600, flex: 1 }}>{title}</span>
        {hint && <span style={{ fontSize: 10.5, color: "var(--color-fg-faint)" }}>{hint}</span>}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-label={open ? "Collapse" : "Expand"}
          style={{ border: 0, background: "transparent", color: "var(--color-fg-muted)", cursor: "pointer", padding: 2, display: "grid" }}>
          {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {open && <div style={{ padding: "8px 10px 10px", overflowY: "auto", minHeight: 0 }}>{children}</div>}
    </div>
  );
}
