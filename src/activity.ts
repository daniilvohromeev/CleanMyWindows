import { useEffect, useRef, useState } from "react";
import {
  call,
  kinds,
  size,
  sum,
  type Item,
  type Outcome,
  type Report,
} from "./api";
import { tr } from "./i18n";
export type Detail = {
  kind: string;
  status: string;
  bytes: number;
  ordinal?: number;
  count?: number;
};
export type SourceLog = {
  provider: string;
  id: string;
  action: "local" | "remote" | "mail";
};
export type Operation = {
  source?: SourceLog;
  id?: string;
  t: number;
  volumes?: Outcome["volumes"];
  title: string;
  detail: string;
  bytes?: number;
  files?: number;
  rows?: Detail[];
  requested?: number;
  confirmed?: number;
  finished?: number;
};
const age = 86400000;
export const retentionDays = [7, 30, 90, 365];
function retention() {
  const saved = Number(localStorage.getItem("cmw.retention"));
  return retentionDays.includes(saved) ? saved : 90;
}
function recent(entries: Operation[], days: number) {
  return entries
    .filter(
      (e) =>
        Number.isFinite(e.t) &&
        e.t > Date.now() - age * days &&
        typeof e.title === "string" &&
        typeof e.detail === "string",
    )
    .slice(0, 100);
}
function read() {
  try {
    const stored = JSON.parse(localStorage.getItem("history") ?? "[]");
    if (!Array.isArray(stored)) return [];
    return recent(stored, retention()).map((e) => ({
      ...e,
      rows: e.rows?.map((row: Detail) =>
        row.status === "pending" ? { ...row, status: "unconfirmed" } : row,
      ),
    }));
  } catch {
    return [];
  }
}
// Compact consecutive identical outcomes, preserving the original review order.
export function compact(rows: Detail[]) {
  const groups: Detail[] = [];
  for (const [index, row] of rows.entries()) {
    const prev = groups.at(-1),
      first = row.ordinal ?? index + 1;
    if (
      prev &&
      prev.kind === row.kind &&
      prev.status === row.status &&
      prev.ordinal! + (prev.count ?? 1) === first
    ) {
      prev.count = (prev.count ?? 1) + (row.count ?? 1);
      prev.bytes += row.bytes;
    } else groups.push({ ...row, ordinal: first, count: row.count ?? 1 });
  }
  return groups;
}
export function fileResults(items: Item[], result?: Outcome): Detail[] {
  const done = new Set(result?.success);
  const pending = new Set(result?.pending);
  return items.map((i) => ({
    kind: i.kind,
    status: done.has(i.id)
      ? "ok"
      : pending.has(i.id)
        ? "pending"
        : (result?.errors?.[i.id] ?? "busy"),
    bytes: result?.confirmed?.[i.id] ?? i.size,
  }));
}
export function operationStats(e: Operation) {
  let failed = 0,
    pending = 0,
    done = 0;
  for (const r of e.rows ?? []) {
    if (r.status === "pending") pending += r.count ?? 1;
    else if (
      [
        "ok",
        "complete",
        "native",
        "cleaned",
        "kept",
        "new",
        "absent",
        "disabled",
        "deferred",
        "excluded",
      ].includes(r.status)
    )
      done += r.count ?? 1;
    else failed += r.count ?? 1;
  }
  return { failed, pending, done };
}
export function cloudDetail(e: Operation) {
  const { failed, pending } = operationStats(e);
  return [
    tr("Запрошено") + " " + size(e.requested ?? 0),
    tr("Подтверждено") + " " + size(e.confirmed ?? 0),
    pending ? tr("Ожидают") + " " + pending : "",
    failed ? tr("Без подтверждения") + " " + failed : "",
  ]
    .filter(Boolean)
    .join(" ");
}
export function useActivity() {
  const [log, setLog] = useState<Operation[]>(read);
  const [days, changeRetention] = useState(retention);
  const [warning, warn] = useState(false);
  const [opened, open] = useState<Operation>();
  const persist = (list: Operation[]) => {
    try {
      localStorage.setItem("history", JSON.stringify(list));
      warn(false);
    } catch {
      warn(true);
    }
  };
  useEffect(() => {
    persist(log);
  }, [log]);
  useEffect(() => {
    const timer = setInterval(
      () => setLog((entries) => recent(entries, days)),
      3600000,
    );
    return () => clearInterval(timer);
  }, [days]);
  function change(days: number) {
    if (!retentionDays.includes(days)) return;
    localStorage.setItem("cmw.retention", String(days));
    changeRetention(days);
    setLog((prev) => recent(prev, days));
    open(undefined);
  }
  function record(
    title: string,
    detail: string,
    bytes = 0,
    files = 0,
    rows: Detail[] = [],
    requested?: number,
    volumes?: Outcome["volumes"],
    source?: SourceLog,
  ) {
    const id = crypto.randomUUID();
    const entry: Operation = {
      id,
      title,
      detail,
      bytes,
      files,
      t: Date.now(),
      rows: compact(rows),
      requested,
      volumes,
      source,
    };
    setLog((prev) => recent([entry, ...prev], days));
    return id;
  }
  function clear() {
    open(undefined);
    setLog([]);
    localStorage.removeItem("history");
  }
  function revise(id: string, patch: Partial<Operation>) {
    const update = (e: Operation) => (e.id === id ? { ...e, ...patch } : e);
    setLog((prev) => prev.map(update));
    open((prev) => prev && update(prev));
  }
  return { log, days, change, opened, open, warning, clear, record, revise };
}

type CloudJob = { id: string; items: Item[]; result: Outcome; started: number };
export function useCloudReceipts(
  revise: (id: string, patch: Partial<Operation>) => void,
  setReport: React.Dispatch<React.SetStateAction<Report | undefined>>,
  finish: (detail: string) => void,
) {
  const jobs = useRef(new Map<string, CloudJob>());
  const active = useRef(false);
  const [status, show] = useState<Operation>();
  async function poll() {
    if (active.current || !jobs.current.size) return;
    active.current = true;
    try {
      for (const [id, job] of jobs.current) {
        const previous = job.result;
        const ids = previous.pending ?? [];
        if (!ids.length) continue;
        let next: Outcome;
        try {
          next = await call<Outcome>("cloud_receipts", { ids });
        } catch {
          if (Date.now() - job.started < 900000) continue;
          next = {
            failed: ids.length,
            errors: Object.fromEntries(ids.map((i) => [i, "unconfirmed"])),
            success: [],
          };
        }
        const result: Outcome = {
          success: [...previous.success, ...next.success],
          failed: previous.failed + next.failed,
          pending: next.pending,
          confirmed: { ...previous.confirmed, ...next.confirmed },
          errors: { ...previous.errors, ...next.errors },
        };
        job.result = result;
        if (
          !next.failed &&
          !next.success.length &&
          next.pending?.length === ids.length
        )
          continue;
        const checked = new Set(next.success);
        const pending = !!result.pending?.length;
        setReport((prev) =>
          !prev
            ? prev
            : {
                ...prev,
                files: prev.files.map((i) =>
                  i.cloud && (checked.has(i.id) || next.errors?.[i.id])
                    ? {
                        ...i,
                        cloud: {
                          ...i.cloud,
                          status: checked.has(i.id) ? "online" : "unknown",
                        },
                      }
                    : i,
                ),
              },
        );
        const entry: Operation = {
          id,
          title: "OneDrive",
          t: job.started,
          detail: "",
          requested: sum(job.items),
          confirmed: Object.values(result.confirmed ?? {}).reduce(
            (s, n) => s + n,
            0,
          ),
          rows: compact(fileResults(job.items, result)),
          finished: pending ? undefined : Date.now(),
        };
        revise(id, {
          rows: entry.rows,
          confirmed: entry.confirmed,
          finished: entry.finished,
        });
        show((prev) => (prev?.id === id ? entry : prev));
        if (!pending) {
          jobs.current.delete(id);
          finish(cloudDetail(entry));
        }
      }
    } finally {
      active.current = false;
    }
  }
  useEffect(() => {
    const timer = setInterval(() => void poll(), 2500);
    return () => clearInterval(timer);
  }, []);
  function track(id: string, items: Item[], result: Outcome) {
    const started = Date.now();
    const entry: Operation = {
      id,
      t: started,
      title: "OneDrive",
      detail: "",
      requested: sum(items),
      confirmed: 0,
      rows: compact(fileResults(items, result)),
    };
    show(entry);
    if (result.pending?.length)
      jobs.current.set(id, { id, items, result, started });
    return entry;
  }
  return { status, track, poll, clear: () => show(undefined) };
}
export type DiagnosticEvent = { action: string; ok: boolean; ms: number };
export const exportRow = (r: Detail) => ({
  kind:
    Object.hasOwn(kinds, r.kind) ||
    [
      "startup",
      "updates",
      "dns",
      "removal",
      "app",
      "files",
      "cloud",
      "disk",
      "summary",
      "task",
      "service",
      "cache",
      "bins",
      "mail",
      "sync",
      "photo",
    ].includes(r.kind)
      ? r.kind
      : "item",
  status: [
    "ok",
    "pending",
    "native",
    "cleaned",
    "kept",
    "new",
    "other",
    "remaining",
    "unverified",
    "changed",
    "denied",
    "missing",
    "busy",
    "unsynced",
    "running",
    "drive",
    "protected",
    "last_copy",
    "unconfirmed",
    "complete",
    "absent",
    "disabled",
    "deferred",
    "limit",
    "partial",
    "unavailable",
    "unrecognized",
    "excluded",
  ].includes(r.status)
    ? r.status
    : "unknown",
  count: Number(r.count) || 1,
  bytes: Number(r.bytes) || 0,
  ordinal: Number(r.ordinal) || 1,
});
