import { Link } from "react-router-dom";

import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/app/theme-toggle";

const NAV_LINKS: Array<{ label: string; href: string }> = [
  { label: "How it works", href: "#how-it-works" },
  { label: "Features", href: "#features" },
  { label: "Architecture", href: "#architecture" },
  { label: "Results", href: "#results" },
];

export function TopNav() {
  return (
    <header
      style={{
        height: 64,
        padding: "0 32px",
        background: "var(--color-bg)",
        position: "sticky",
        top: 0,
        zIndex: 30,
      }}
    >
      <nav
        style={{
          maxWidth: 1300,
          height: "100%",
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          <Link to="/" style={{ display: "inline-flex" }}>
            <Logo size={22} withWordmark />
          </Link>
          <ul
            style={{
              display: "flex",
              alignItems: "center",
              gap: 22,
              listStyle: "none",
              margin: 0,
              padding: 0,
            }}
          >
            {NAV_LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  style={{
                    fontSize: 14,
                    fontWeight: 500,
                    color: "var(--color-fg)",
                  }}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <ThemeToggle />
          <Link
            to="/overview"
            style={{
              fontSize: 14,
              fontWeight: 500,
              color: "var(--color-fg)",
            }}
          >
            Dashboard
          </Link>
          <Link to="/chat" className="ob-btn ob-btn-primary">
            Try the chat demo
          </Link>
        </div>
      </nav>
    </header>
  );
}
