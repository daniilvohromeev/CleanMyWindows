import { useEffect, useMemo, useState } from "react";
import { call, type Product } from "./api";
import type { Catalog, Software } from "./Storage";
import { tr } from "./i18n";

export type Footprint = {
  id: string;
  installed: number;
  data: number;
  cache: number;
  shared: number;
  skipped: number;
  files: number;
  inspected: number;
  icon?: string;
};
export type Installed = Product & {
  source: string;
  path: string;
  state: string;
  block: string;
  issue: string;
  native: string;
  updateId?: string;
  launchable: boolean;
  footprint?: Footprint;
  registered: boolean;
};
import { collectUsage, publisherName, type Usage } from "./appUsage";
export { isUnused, type Usage } from "./appUsage";
function get<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
  } catch {
    return fallback;
  }
}
export function useObservations(apps?: Product[]) {
  const [enabled, enable] = useState(() => get("cmw.useOptIn", false));
  const [data, set] = useState<Usage>(() => get("cmw.appUse", {}));
  const [error, warn] = useState("");
  const [active, show] = useState(new Set<string>());
  function clear() {
    localStorage.removeItem("cmw.appUse");
    set({});
    show(new Set());
  }
  function change(value: boolean) {
    enable(value);
    localStorage.setItem("cmw.useOptIn", String(value));
    if (!value) clear();
  }
  useEffect(() => {
    if (!enabled || !apps?.length) return;
    let current = true,
      busy = false;
    const sample = async () => {
      if (busy) return;
      busy = true;
      try {
        const ids = new Set(await call<string[]>("app_observe"));
        if (!current) return;
        show(ids);
        warn("");
        const now = Date.now();
        set((previous) => collectUsage(previous, apps, ids, now));
      } catch (e) {
        if (current) warn(String(e));
      } finally {
        busy = false;
      }
    };
    void sample();
    const timer = setInterval(() => void sample(), 60000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [enabled, apps]);
  useEffect(() => {
    if (enabled)
      try {
        localStorage.setItem("cmw.appUse", JSON.stringify(data));
      } catch {
        warn(tr("Не удалось сохранить историю приложений"));
      }
  }, [enabled, data]);
  return {
    enabled,
    data,
    change,
    clear,
    error,
    active,
    missing: Object.values(data).filter((o) => o.absent),
  };
}
export type Observations = ReturnType<typeof useObservations>;

function index(registry: Product[], fast: Software[], all?: Catalog) {
  const rows = new Map<string, Installed>();
  for (const p of registry)
    rows.set(p.id, {
      ...p,
      source: "Win32",
      path: "",
      state: "registered",
      registered: true,
      block: p.block ?? "",
      issue: "",
      launchable: false,
      native: "",
    });
  for (const p of [...fast, ...(all?.apps ?? [])]) {
    const id = p.product || p.source + "/" + (p.native_id || p.path);
    const prev = rows.get(id);
    if (!id || !p.name) continue;
    const source = p.source || "unknown";
    rows.set(id, {
      id,
      name: p.name,
      source,
      version: p.version || prev?.version || "",
      publisher: p.publisher || prev?.publisher || "",
      path: p.path || prev?.path || "",
      state: p.state,
      registered: !!p.product,
      launchable: p.launchable ?? prev?.launchable ?? false,
      updateId: p.vendor ?? prev?.updateId,
      issue: p.issue || "",
      block:
        p.block ||
        prev?.block ||
        (!p.product && p.state !== "package" ? "external" : ""),
      native: p.native_id ?? "",
      size: p.estimate || prev?.size || 0,
    });
  }
  return [...rows.values()];
}

export function useApplications(registry: Product[], revision: number) {
  const [fast, show] = useState<Software[]>([]);
  const [catalog, merge] = useState<Catalog>();
  const [sizes, record] = useState<Record<string, Footprint>>({});
  const [error, warn] = useState("");
  const [measuring, meter] = useState(false);
  const [loading, wait] = useState(true);
  const [reload, refresh] = useState(0);
  useEffect(() => {
    let current = true;
    warn("");
    wait(true);
    record({});
    merge(undefined);
    show([]);
    let pending = 2;
    const finish = () => {
      if (current && --pending === 0) wait(false);
    };
    call<Catalog>("app_catalog")
      .then((c) => {
        if (current) merge(c);
      })
      .catch((e) => {
        if (current) warn(String(e));
      })
      .finally(finish);
    async function read() {
      try {
        const apps = await call<Software[]>("registered_apps").finally(finish);
        if (!current) return;
        show(apps);
        meter(true);
        const token = await call<string>("app_measure_start");
        const ids = apps.flatMap((p) => (p.product ? [p.product] : []));
        for (let i = 0; current && i < ids.length; i += 8) {
          const rows = await call<Footprint[]>("app_measure", {
            ids: ids.slice(i, i + 8),
            token,
          });
          if (current)
            record((cache) => ({
              ...cache,
              ...Object.fromEntries(rows.map((r) => [r.id, r])),
            }));
        }
      } catch (e) {
        if (current) warn(String(e));
      } finally {
        if (current) meter(false);
      }
    }
    void read();
    return () => {
      current = false;
    };
  }, [revision, reload]);
  const rows = useMemo(
    () =>
      index(registry, fast, catalog).map((a) => {
        const footprint = sizes[a.id];
        return { ...a, footprint };
      }),
    [registry, fast, catalog, sizes],
  );
  return {
    rows,
    issues: catalog?.issues ?? [],
    error,
    loading,
    measuring,
    refresh: () => refresh((n) => n + 1),
  };
}

export function appSize(a: Installed) {
  const v = a.footprint;
  return v?.inspected ? v.installed + v.cache + v.data : a.size;
}
export function vendor(app: Installed) {
  return publisherName(app.publisher) || tr("Издатель неизвестен");
}
