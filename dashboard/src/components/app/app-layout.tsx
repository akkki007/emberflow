import { Outlet, useLocation } from "react-router-dom";

import { useResult } from "@/lib/api";

import { AppHeader } from "./app-header";
import { Sidebar } from "./sidebar";

const LIVE_PATHS = ["/chat", "/map", "/routes", "/fleet", "/model", "/location"];

export function AppLayout() {
  // Live-system pages use the full width; report pages keep the reading width.
  const { pathname } = useLocation();
  const wide = LIVE_PATHS.some((p) => pathname.startsWith(p));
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
          <div style={{ maxWidth: wide ? 1600 : 1080, margin: "0 auto" }}>
            {!wide && <StaleResults />}
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

/** Result pages replay results/phase3-4. Until they are re-run on the India
 * fleet (the summary's node list then carries zones), say so on every page. */
function StaleResults() {
  const { data } = useResult<{ config?: { nodes?: { zone?: string }[] } }>("phase3/summary.json");
  if (!data || data.config?.nodes?.[0]?.zone) return null;
  return (
    <div className="ob-card-flat" style={{ padding: "10px 14px", marginBottom: 20, fontSize: 13, lineHeight: 1.5, background: "var(--color-bg-tinted-yellow)", border: "none" }}>
      These results come from the earlier Edge / Poland / France / Texas fleet. The live system now runs on 15 India nodes;
      run <code>uv run python scripts/pipeline.py --from 2</code> to regenerate them.
    </div>
  );
}
