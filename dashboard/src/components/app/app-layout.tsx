import { Outlet, useLocation } from "react-router-dom";

import { AppHeader } from "./app-header";
import { Sidebar } from "./sidebar";

export function AppLayout() {
  // The chat demo uses the full width; report pages keep the reading width.
  const wide = useLocation().pathname.startsWith("/chat");
  return (
    <div
      style={{
        minHeight: "100vh",
        display: "grid",
        gridTemplateColumns: "auto 1fr",
        background: "var(--color-bg)",
      }}
    >
      <Sidebar />
      <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <AppHeader />
        <main style={{ flex: 1, padding: wide ? "24px 28px" : "32px 36px", minWidth: 0 }}>
          <div style={{ maxWidth: wide ? 1480 : 1080, margin: "0 auto" }}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
