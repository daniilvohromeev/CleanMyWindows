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
  channels: string[];
  inApp: string[];
  snoozed: Record<string, number>;
  mutedNames: Record<string, string>;
  reminderDays: number;
  binGb: number;
  sensorWatch: boolean;
  thresholds: Record<string, number>;
  tips: boolean;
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
  channels: ["disk", "memory"],
  inApp: [],
  snoozed: {},
  mutedNames: {},
  reminderDays: 7,
  binGb: 5,
  sensorWatch: false,
  thresholds: {},
  tips: true,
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
    for (const k of ["channels", "inApp"] as const) {
      safe[k] = Array.isArray(saved[k])
        ? saved[k].filter(
            (s: unknown) => typeof s === "string" && s.length < 24,
          )
        : defaults[k];
    }
    for (const k of ["thresholds", "snoozed"] as const) {
      safe[k] = Object.fromEntries(
        Object.entries(saved[k] ?? {}).filter(
          ([id, v]) =>
            /^[0-9a-f]{64}$/.test(id) &&
            Number.isSafeInteger(v) &&
            Number(v) > 0,
        ),
      ) as Record<string, number>;
    }
    safe.mutedNames = Object.fromEntries(
      Object.entries(saved.mutedNames ?? {}).filter(
        ([id, name]) => safe.snoozed[id] && typeof name === "string",
      ),
    ) as Record<string, string>;
    if (![1, 3, 7, 14, 30].includes(safe.reminderDays)) safe.reminderDays = 7;
    if (![1, 2, 5, 10, 20, 50].includes(safe.binGb)) safe.binGb = 5;
    return safe;
  } catch {
    return { ...defaults };
  }
}

export type Notice = {
  kind: string;
  drive: string;
  value: number;
  timestamp: number;
  id?: string;
  target?: string;
  uid?: string;
  read?: boolean;
  resolved?: boolean;
};
const messageKey = "cmw.notices.v1";
function currentNotices(list: Notice[]) {
  const now = Date.now();
  return list
    .filter(
      (n) =>
        n &&
        typeof n.kind === "string" &&
        typeof n.drive === "string" &&
        n.timestamp <= now + 300000 &&
        n.timestamp > now - 30 * 86400000,
    )
    .slice(0, 50);
}
function inbox() {
  try {
    return currentNotices(JSON.parse(localStorage.getItem(messageKey) ?? "[]"));
  } catch {
    return [];
  }
}
export function message(n: Notice) {
  switch (n.kind) {
    case "hung":
      return n.drive + "  " + tr("Не отвечает");
    case "external":
      return tr("Подключён внешний диск") + " " + n.drive;
    case "externalLow":
      return tr("Мало места на диске") + " " + n.drive;
    case "battery":
      return tr("Батарея разряжается") + " " + n.value + "%";
    case "driveHealth":
      return tr("Сохраните резервную копию данных") + "  " + n.drive;
    case "accessory":
      return (
        tr("Низкий заряд ") +
        (n.drive || tr("Устройство")) +
        "  " +
        n.value +
        "%"
      );
    case "bin":
      return tr("Корзина Windows") + "  " + n.drive + "  " + size(n.value);
    case "temperature":
      return n.drive + "  " + n.value + " °C";
    case "remind":
      return tr("Пора проверить компьютер");
    case "memory":
      return tr("Высокая загрузка памяти") + " " + n.value + "%";
    case "disk":
      return n.drive + " " + tr("Свободно ") + size(n.value);
    case "removed":
      return n.drive
        ? tr("Больше нет в каталоге ") + n.drive
        : tr("Список установленных программ изменился. Проверьте остатки.");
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
  const [notices, setNotices] = useState<Notice[]>(inbox);
  useEffect(() => {
    try {
      localStorage.setItem(messageKey, JSON.stringify(notices));
    } catch {}
  }, [notices]);
  useEffect(() => {
    const timer = setInterval(
      () => setNotices((old) => currentNotices(old)),
      3600000,
    );
    return () => clearInterval(timer);
  }, []);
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
          mutedNames: undefined,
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
          setNotices((list) =>
            list.filter(
              (n) =>
                p.enabled &&
                (n.kind === "remind"
                  ? p.remind
                  : n.kind === "removed"
                    ? p.removed
                    : p.channels.includes(n.kind)),
            ),
          );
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
    if (
      delta.sensorWatch !== undefined &&
      delta.sensorWatch !== latest.current.sensorWatch
    ) {
      next.channels = next.channels.filter(
        (k) => !["temperature", "driveHealth"].includes(k),
      );
      if (delta.sensorWatch) next.channels.push("temperature", "driveHealth");
    }
    if (delta.remind === false || delta.removed === false)
      next.channels = next.channels.filter(
        (k) => k !== "remind" && k !== "removed",
      );
    if (next.remind && !next.since) next.since = Date.now();
    if (!next.enabled)
      Object.assign(next, {
        minimize: false,
        notify: false,
        remind: false,
        removed: false,
        sensorWatch: false,
      });
    return update(
      next,
      true,
      Object.keys(delta).every((k) => k === "growth" || k === "observe"),
    );
  }
  useEffect(() => {
    function receive(n: Notice) {
      if (n.id && latest.current.snoozed[n.id] > Date.now()) return;
      const entry = { ...n, uid: crypto.randomUUID() };
      setNotices((old) =>
        currentNotices([
          entry,
          ...old.map((item) =>
            item.id && item.id === n.id ? { ...item, resolved: true } : item,
          ),
        ]),
      );
      live.current.notify(message(n));
    }
    if (preview) {
      const show = (event: Event) =>
        receive((event as CustomEvent<Notice>).detail);
      window.addEventListener("demo-monitor", show);
      return () => window.removeEventListener("demo-monitor", show);
    }
    const remove = [
      listen<string>("tray-action", (e) => live.current.route(e.payload)),
      listen<Notice>("monitor-notice", (e) => receive(e.payload)),
      listen<string[]>("monitor-resolved", (e) =>
        setNotices((list) =>
          list.map((n) =>
            n.id && e.payload.includes(n.id) ? { ...n, resolved: true } : n,
          ),
        ),
      ),
      listen("monitor-delivery-error", () =>
        live.current.notify(tr("Уведомления Windows недоступны")),
      ),
      listen("monitor-storage-error", () =>
        live.current.notify(tr("Не удалось сохранить локальные показатели")),
      ),
    ];
    return () =>
      remove.forEach((p) => {
        void p.then((fn) => fn());
      });
  }, []);
  useEffect(() => {
    if (last)
      setNotices((entries) =>
        entries.map((n) =>
          n.kind === "remind" && last >= n.timestamp
            ? { ...n, resolved: true }
            : n,
        ),
      );
  }, [last]);
  function dismiss(n?: Notice) {
    setNotices((entries) =>
      n ? entries.filter((v) => v.uid !== n.uid) : entries.slice(1),
    );
  }
  async function snooze(n: Notice, days: number) {
    if (!n.id) return;
    const current = latest.current;
    const until = days ? Date.now() + days * 86400000 : Number.MAX_SAFE_INTEGER;
    if (
      await change({
        snoozed: { ...current.snoozed, [n.id]: until },
        mutedNames: { ...current.mutedNames, [n.id]: message(n) },
      })
    )
      dismiss(n);
  }
  async function restore(id: string) {
    const quiet = { ...latest.current.snoozed },
      names = { ...latest.current.mutedNames };
    delete quiet[id];
    delete names[id];
    return change({ snoozed: quiet, mutedNames: names });
  }
  return {
    opts,
    change,
    error,
    pending,
    notices,
    notice: notices[0],
    mark: (n?: Notice) =>
      setNotices((entries) =>
        entries.map((e) => (!n || e.uid === n.uid ? { ...e, read: true } : e)),
      ),
    clear: () => setNotices([]),
    dismiss,
    snooze,
    restore,
    next: (last || opts.since) + opts.reminderDays * 86400000,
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
  power_state?: "absent" | "present" | "unknown" | "unavailable";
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
export function useSamples(enabled = true) {
  const [values, set] = useState<Sample[]>([]);
  const [drives, volumes] = useState<Source[]>();
  const [issue, warn] = useState("");
  const [failedSource, source] = useState<"drives" | "sample">("sample");
  const [volumesAt, checked] = useState(0);
  const [retry, update] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true,
      running = false,
      refresh = 0;
    async function read() {
      if (document.hidden || running || !live) return;
      running = true;
      let kind: "sample" | "drives" = "sample";
      try {
        const data = await call<Sample>("monitor_sample");
        if (!live) return;
        set((old) =>
          old.at(-1)?.timestamp === data.timestamp
            ? old
            : [...old.slice(-29), data],
        );
        if (refresh <= Date.now()) {
          kind = "drives";
          const list = await call<Source[]>("storage_sources");
          if (!live) return;
          volumes(list);
          checked(Date.now());
          refresh = Date.now() + 30000;
        }
        warn("");
      } catch (e) {
        if (live) {
          source(kind);
          warn(String(e));
        }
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
  }, [enabled, retry]);
  return {
    values,
    sample: values.at(-1),
    drives,
    issue,
    failedSource,
    successAt: failedSource === "drives" ? volumesAt : values.at(-1)?.timestamp,
    retry: () => update((v) => v + 1),
  };
}
export function spaceStatus(p: Options, s: Source) {
  return s.total > 0 && s.free < p.freeGb * 1024 ** 3;
}
