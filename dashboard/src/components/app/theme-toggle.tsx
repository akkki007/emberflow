
import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type Theme = "system" | "light" | "dark";

const STORAGE_KEY = "ef-theme";

/**
 * Read the current theme from <html data-theme="...">. The inline
 * pre-paint script in `app/layout.tsx` sets the attribute on first
 * load if localStorage has a saved choice; otherwise the attribute
 * is absent and "system" is the effective theme.
 */
function getThemeSnapshot(): Theme {
  const value = document.documentElement.getAttribute("data-theme");
  return value === "light" || value === "dark" ? value : "system";
}

/**
 * The server can't observe <html>'s runtime attribute, so for SSR
 * we always return "system". React reconciles on first client mount.
 */
function getServerThemeSnapshot(): Theme {
  return "system";
}

/**
 * Subscribe to <html data-theme> changes via MutationObserver so
 * a click on the toggle (which writes the attribute) re-renders
 * every mounted ThemeToggle.
 */
function subscribeThemeChanges(callback: () => void): () => void {
  if (typeof MutationObserver === "undefined") {
    return () => {};
  }
  const observer = new MutationObserver(callback);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

const ICON_BUTTON_STYLE: React.CSSProperties = {
  width: 30,
  height: 30,
  padding: 0,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
};

/**
 * Three-state theme toggle. Cycles `system → light → dark → system`.
 * Persists the user's choice in localStorage and stamps `data-theme`
 * on `<html>` so the CSS overrides in `globals.css` take effect.
 *
 * The matching no-flash script in `src/app/layout.tsx` reads
 * localStorage before paint, so a returning user with "Dark" picked
 * doesn't see a light flash before this component hydrates.
 *
 * Uses `useSyncExternalStore` instead of `useState + useEffect` so
 * the React 19 "no setState in effects" rule stays happy — the
 * `data-theme` attribute on <html> is the authoritative store and
 * we subscribe to its changes via MutationObserver. The toggle
 * itself mutates that attribute on click; the snapshot read picks
 * up the change and the button label re-renders.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(
    subscribeThemeChanges,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  function applyTheme(next: Theme) {
    try {
      if (next === "system") {
        localStorage.removeItem(STORAGE_KEY);
        document.documentElement.removeAttribute("data-theme");
      } else {
        localStorage.setItem(STORAGE_KEY, next);
        document.documentElement.setAttribute("data-theme", next);
      }
    } catch {
      // localStorage may be blocked; still flip data-theme so the
      // current page reflects the click — just doesn't persist.
      if (next === "system") {
        document.documentElement.removeAttribute("data-theme");
      } else {
        document.documentElement.setAttribute("data-theme", next);
      }
    }
  }

  function cycle() {
    applyTheme(theme === "system" ? "light" : theme === "light" ? "dark" : "system");
  }

  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  const label =
    theme === "light"
      ? "Theme: light (click for dark)"
      : theme === "dark"
        ? "Theme: dark (click for system)"
        : "Theme: system (click for light)";

  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={label}
      title={label}
      className="ob-btn ob-btn-ghost"
      style={ICON_BUTTON_STYLE}
    >
      <Icon size={16} strokeWidth={1.75} />
    </button>
  );
}
