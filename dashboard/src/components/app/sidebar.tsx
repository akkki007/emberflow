import type { ComponentType, SVGProps } from "react";
import { NavLink } from "react-router-dom";
import { Activity, BarChart3, Gauge, LayoutDashboard, Leaf, MessageSquare, Repeat2, SlidersHorizontal, Sparkles } from "lucide-react";

import { Logo } from "@/components/brand/logo";

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;
type NavItem = { label: string; href: string; Icon: IconComponent };

// Views from the build plan's Frontend table get added here as their phase lands.
const NAV: NavItem[] = [
  { label: "Live routing", href: "/chat", Icon: MessageSquare },
  { label: "Overview", href: "/overview", Icon: LayoutDashboard },
  { label: "Workload", href: "/workload", Icon: Repeat2 },
  { label: "Jev calibration", href: "/calibration", Icon: Gauge },
  { label: "Run comparison", href: "/runs", Icon: BarChart3 },
  { label: "Carbon over time", href: "/carbon", Icon: Leaf },
  { label: "Joint policy", href: "/joint", Icon: Sparkles },
  { label: "Sweep explorer", href: "/sweep", Icon: SlidersHorizontal },
  { label: "Queue debt", href: "/queue", Icon: Activity },
];

export function Sidebar() {
  return (
    <aside
      style={{
        width: 244,
        flexShrink: 0,
        height: "100vh",
        position: "sticky",
        top: 0,
        background: "var(--color-bg-soft)",
        borderRight: "1px solid var(--color-border-hairline)",
        display: "flex",
        flexDirection: "column",
        padding: "16px 12px",
      }}
    >
      <NavLink
        to="/"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "6px 6px 18px",
        }}
      >
        <Logo size={20} withWordmark />
      </NavLink>

      <nav style={{ display: "flex", flexDirection: "column", gap: 1 }}>
        {NAV.map(({ label, href, Icon }) => (
          <NavLink
            key={href}
            to={href}
            style={({ isActive }) => ({
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "6px 8px",
              borderRadius: "var(--radius-2)",
              fontSize: 14,
              fontWeight: isActive ? 500 : 400,
              color: isActive ? "var(--color-fg)" : "var(--color-fg-muted)",
              background: isActive ? "var(--color-nav-active-bg)" : "transparent",
              transition: "background 120ms ease, color 120ms ease",
            })}
          >
            {({ isActive }) => (
              <>
                <Icon
                  size={16}
                  strokeWidth={isActive ? 2 : 1.75}
                  style={{
                    color: isActive ? "var(--color-fg)" : "var(--color-fg-faint)",
                    flexShrink: 0,
                  }}
                />
                <span>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div style={{ flex: 1 }} />
      <div
        style={{
          fontSize: 11,
          color: "var(--color-fg-faint)",
          padding: "12px 8px 4px",
          lineHeight: 1.5,
        }}
      >
        Live routing runs on the India fleet. The other views replay simulator runs.
      </div>
    </aside>
  );
}
