import type { ComponentType, SVGProps } from "react";
import { NavLink } from "react-router-dom";
import { Activity, BarChart3, Calculator, LayoutDashboard, Map as MapIcon, MapPin, MessageSquare, Route, Server, SlidersHorizontal, Sparkles } from "lucide-react";

import { Logo } from "@/components/brand/logo";

type IconComponent = ComponentType<SVGProps<SVGSVGElement> & { size?: number | string }>;
type NavItem = { label: string; href: string; Icon: IconComponent };

// Live system: one shared session across these pages. Research results: replays of simulator runs.
const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: "Live system",
    items: [
      { label: "Chat console", href: "/chat", Icon: MessageSquare },
      { label: "Network map", href: "/map", Icon: MapIcon },
      { label: "Route scoring", href: "/routes", Icon: Route },
      { label: "Fleet & queues", href: "/fleet", Icon: Server },
      { label: "Cost model", href: "/model", Icon: Calculator },
      { label: "Location", href: "/location", Icon: MapPin },
    ],
  },
  {
    title: "Research results",
    items: [
      { label: "Overview", href: "/overview", Icon: LayoutDashboard },
      { label: "Run comparison", href: "/runs", Icon: BarChart3 },
      { label: "Joint policy", href: "/joint", Icon: Sparkles },
      { label: "Sweep explorer", href: "/sweep", Icon: SlidersHorizontal },
      { label: "Queue debt", href: "/queue", Icon: Activity },
    ],
  },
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

      {GROUPS.map((g) => (
      <nav key={g.title} style={{ display: "flex", flexDirection: "column", gap: 1, marginBottom: 18 }}>
        <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--color-fg-faint)", padding: "0 8px 6px" }}>
          {g.title}
        </div>
        {g.items.map(({ label, href, Icon }) => (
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
      ))}

      <div style={{ flex: 1 }} />
      <div
        style={{
          fontSize: 11,
          color: "var(--color-fg-faint)",
          padding: "12px 8px 4px",
          lineHeight: 1.5,
        }}
      >
        Live system: 15 India nodes, one shared session across its pages. Research results replay simulator runs.
      </div>
    </aside>
  );
}
