import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { call, preview, size } from "./api";
import { locale, tr } from "./i18n";
import type { Source } from "./Storage";

export type Options = {
  enabled: boolean;
  minimize: boolean;
  notify: boolean;
  remind: boolean;
  removed: boolean;
  freeGb: number;
  memoryPercent: number;
  growth: boolean;
  observe: boolean;
  since: number;
};
const defaults: Options = {
  enabled: false,
  minimize: false,
  notify: false,
  remind: false,
  removed: false,
  freeGb: 15,
  memoryPercent: 90,
  growth: false,
  observe: false,
  since: 0,
};
const key = "monitoring-v1";
export function readOptions(): Options {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    if (!saved) return { ...defaults };
    const safe = { ...defaults };
    for (const k of Object.keys(defaults) as (keyof Options)[]) {
      if (typeof saved[k] === typeof defaults[k])
        Object.assign(safe, { [k]: saved[k] });
    }
    safe.freeGb = [5, 10, 15, 20, 30, 50].includes(safe.freeGb)
      ? safe.freeGb
      : 15;
    safe.memoryPercent = [75, 80, 85, 90, 95].includes(safe.memoryPercent)
      ? safe.memoryPercent
      : 90;
    return safe;
  } catch {
    return { ...defaults };
  }
}

type Notice = { kind: string; drive: string; value: number; timestamp: number };
export function message(n: Notice) {
  switch (n.kind) {
    case "memory":
      return tr("Высокая загрузка памяти") + " " + n.value + "%";
    case "disk":
      return n.drive + " " + tr("Свободно ") + size(n.value);
    case "removed":
      return tr("Есть удалённые программы. Проверьте потеряшки.");
    default:
      return tr("Прошла неделя с последней проверки");
  }
}
export function useMonitor(
  last: number,
  route: (s: string) => void,
  notify: (s: string) => void,
) {
  const [opts, setOpts] = useState(readOptions);
  const [notice, setNotice] = useState<Notice>();
  const [pending, setPending] = useState(false);
  const [error, warn] = useState("");
  const english = locale() === "en";
  const live = useRef({ route, notify });
  live.current = { route, notify };
  const committed = useRef(opts);
  const latest = useRef(opts);
  const revision = useRef(0);
  const serial = useRef(Promise.resolve(true));
  function update(p: Options, user: boolean, localOnly = false) {
    const current = ++revision.current;
    const configure = (state: Options) =>
      call("monitor_configure", {
        prefs: {
          ...state,
          lang: english ? "en" : "ru",
          lastScan: last || state.since,
        },
      });
    if (user) {
      // A controlled switch must reflect the click in this render. Roll
      // back to the last acknowledged values if native setup fails.
      try {
        localStorage.setItem(key, JSON.stringify(p));
      } catch (e) {
        warn(String(e));
        live.current.notify(String(e));
        return Promise.resolve(false);
      }
      latest.current = p;
      setOpts(p);
    }
    setPending(true);
    serial.current = serial.current.then(async () => {
      try {
        if (!localOnly) await configure(p);
        if (user) {
          committed.current = p;
          if (!p.enabled) setNotice(undefined);
        }
        warn("");
        return true;
      } catch (e) {
        if (current === revision.current) {
          latest.current = committed.current;
          setOpts(committed.current);
          try {
            localStorage.setItem(key, JSON.stringify(committed.current));
          } catch {}
        }
        warn(String(e));
        live.current.notify(String(e));
        return false;
      } finally {
        if (current === revision.current) setPending(false);
      }
    });
    return serial.current;
  }
  useEffect(() => {
    if (opts.enabled) update(opts, false);
  }, [last, english]);
  function change(delta: Partial<Options>) {
    const next = { ...latest.current, ...delta };
    if (next.remind && !next.since) next.since = Date.now();
    if (!next.enabled)
      Object.assign(next, {
        minimize: false,
        notify: false,
        remind: false,
        removed: false,
      });
    return update(
      next,
      true,
      Object.keys(delta).every((k) => k === "growth" || k === "observe"),
    );
  }
  useEffect(() => {
    if (preview) return;
    const remove = [
      listen<string>("tray-action", (e) => live.current.route(e.payload)),
      listen<Notice>("monitor-notice", (e) => {
        setNotice(e.payload);
        live.current.notify(message(e.payload));
      }),
      listen("monitor-delivery-error", () =>
        live.current.notify(tr("Уведомления Windows недоступны")),
      ),
    ];
    return () =>
      remove.forEach((p) => {
        void p.then((fn) => fn());
      });
  }, []);
  return {
    opts,
    change,
    error,
    pending,
    notice,
    dismiss: () => setNotice(undefined),
  };
}
export type MonitorController = ReturnType<typeof useMonitor>;
export type Sample = {
  utilization?: { user: number; kernel: number; idle: number } | null;
  pressure?: "normal" | "watch" | "high" | null;
  details?: {
    committed: number;
    limit: number;
    peak: number;
    system_cache: number;
    paged_pool: number;
    nonpaged_pool: number;
    pagefiles?: { count: number; used: number; total: number } | null;
  } | null;
  vpn?: boolean | null;
  links?:
    | {
        name: string;
        kind: string;
        route: boolean;
        speed?: number | null;
        measured: boolean;
        observed: number;
      }[]
    | null;

  cpu?: number | null;
  gpu?: number | null;
  total?: number | null;
  available?: number | null;
  rx?: number | null;
  tx?: number | null;
  battery?: {
    percent: number | null;
    charging: boolean;
    ac: boolean | null;
    remaining: number | null;
  } | null;
  uptime?: number | null;
  timestamp: number;
};
export function memory(sample?: Sample) {
  return sample?.total && sample.available != null
    ? (1 - sample.available / sample.total) * 100
    : null;
}
export function pct(v?: number | null) {
  return v == null ? "—" : Math.round(v) + "%";
}
export function rate(v?: number | null) {
  return v == null ? "—" : size(v) + tr("/с");
}
export function useSamples() {
  const [values, set] = useState<Sample[]>([]);
  const [drives, volumes] = useState<Source[]>();
  const [issue, warn] = useState("");
  useEffect(() => {
    let live = true,
      running = false,
      refresh = 0;
    async function read() {
      if (document.hidden || running || !live) return;
      running = true;
      try {
        const data = await call<Sample>("monitor_sample");
        if (!live) return;
        set((old) =>
          old.at(-1)?.timestamp === data.timestamp
            ? old
            : [...old.slice(-29), data],
        );
        if (refresh <= Date.now()) {
          const list = await call<Source[]>("storage_sources");
          if (!live) return;
          volumes(list);
          refresh = Date.now() + 30000;
        }
        warn("");
      } catch (e) {
        if (live) warn(String(e));
      } finally {
        running = false;
      }
    }
    void read();
    const id = window.setInterval(read, 2000);
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  return { values, sample: values.at(-1), drives, issue };
}
export function spaceStatus(p: Options, s: Source) {
  return !s.removable && s.total > 0 && s.free < p.freeGb * 1024 ** 3;
}
