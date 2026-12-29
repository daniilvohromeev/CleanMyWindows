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
export type Scheme = Exclude<Preference, "system">;
export const palettes = {
  windows: "Windows Blue",
  aurora: "Aurora",
  ocean: "Ocean",
  nordic: "Nordic",
  forest: "Forest",
  sunset: "Sunset",
} as const;
export type Palette = keyof typeof palettes;
const isPalette = (value: string | null): value is Palette =>
  value !== null && Object.hasOwn(palettes, value);
const paletteKeys: Record<Scheme, string> = {
  light: "cmw.palette.light",
  dark: "cmw.palette.dark",
};
function loadPalettes(): Record<Scheme, Palette> {
  const read = (scheme: Scheme): Palette => {
    try {
      const key = localStorage.getItem(paletteKeys[scheme]);
      if (isPalette(key)) return key;
    } catch {
      /* Storage may be disabled. */
    }
    return "windows";
  };
  return { light: read("light"), dark: read("dark") };
}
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
  const [colors, setColors] = useState(loadPalettes);
  const current = preference === "system" ? system : preference;

  const palette = colors[current];
  useLayoutEffect(() => {
    const root = document.documentElement;
    const flipped = root.dataset.theme && root.dataset.theme !== current;
    root.dataset.theme = current;
    root.dataset.palette = palette;
    root.dataset.preference = preference;
    // Wallpaper gradients switch immediately. Finish only colour transitions
    // so the old bright labels never linger on a newly light surface.
    if (flipped) {
      for (const animation of document.getAnimations()) {
        if (
          animation instanceof CSSTransition &&
          ["color", "background-color"].includes(animation.transitionProperty)
        )
          animation.finish();
      }
    }
  }, [current, palette, preference]);

  // WebView2 shares local storage between the main window and the tray.
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === null || event.key === "theme")
        setPreference(loadPreference());
      if (event.key === null || Object.values(paletteKeys).includes(event.key))
        setColors(loadPalettes());
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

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
  function choosePalette(scheme: Scheme, value: Palette) {
    if (!isPalette(value)) return;
    setColors((old) => ({ ...old, [scheme]: value }));
    try {
      localStorage.setItem(paletteKeys[scheme], value);
    } catch {
      /* Use the selection for the current session. */
    }
  }
  return { preference, current, choose, colors, choosePalette };
}
