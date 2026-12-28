import { tr } from "./i18n";
import { useEffect, useLayoutEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauri } from "@tauri-apps/api/core";

export const themes = {
  get system() {
    return tr("Как в Windows");
  },
  get light() {
    return tr("Светлая");
  },
  get dark() {
    return tr("Тёмная");
  },
};
type Preference = keyof typeof themes;
type Scheme = Exclude<Preference, "system">;
const media = window.matchMedia("(prefers-color-scheme: dark)");
const browserTheme = (): Scheme => (media.matches ? "dark" : "light");

function loadPreference(): Preference {
  try {
    const saved = localStorage.getItem("theme");
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    // Use the system theme if browser storage is disabled.
  }
  return "system";
}

export function useTheme() {
  const [preference, setPreference] = useState(loadPreference);
  const [system, setSystem] = useState(browserTheme);
  const current = preference === "system" ? system : preference;

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = current;
  }, [current]);

  useEffect(() => {
    let disposed = false;
    let native = false;
    let unlisten: (() => void) | undefined;
    function updateBrowser() {
      if (!native) setSystem(browserTheme());
    }
    media.addEventListener("change", updateBrowser);
    updateBrowser();
    // WebView2 can expose a different color scheme than Windows. Prefer the
    // window's native signal when available, including while a theme is pinned.
    async function watchWindow() {
      const win = getCurrentWindow();
      const stop = await win.onThemeChanged(({ payload }) => {
        if (disposed) return;
        native = true;
        setSystem(payload);
      });
      if (disposed) return stop();
      unlisten = stop;
      const initial = await win.theme();
      if (!disposed && !native && initial) {
        native = true;
        setSystem(initial);
      }
    }
    if (isTauri()) void watchWindow().catch(updateBrowser);
    return () => {
      disposed = true;
      media.removeEventListener("change", updateBrowser);
      unlisten?.();
    };
  }, []);

  function choose(value: string) {
    if (value !== "system" && value !== "light" && value !== "dark") return;
    setPreference(value);
    try {
      localStorage.setItem("theme", value);
    } catch {
      // The selected palette still applies for this session.
    }
  }
  return { preference, current, choose };
}
