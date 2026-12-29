import type { Operation } from "./activity";

// Retained independently of the 100 most recent reports. Only local calendar
// days, stable task codes and sums survive. No names, paths or account IDs.
export const operations = [
  "smart",
  "scan",
  "map",
  "cleanup",
  "personal",
  "cache",
  "plan",
  "remnants",
  "build",
  "thumbnails",
  "models",
  "disk",
  "external",
  "recycle",
  "uninstall",
  "startup",
  "background",
  "update",
  "release",
  "remote",
  "mail",
  "archive",
  "mailTrash",
  "settings",
  "other",
] as const;
export type Code = (typeof operations)[number];
export type Facts = { code?: Code; elapsed?: number; failed?: boolean };
type Values = {
  count: number;
  bytes: number;
  files: number;
  driveChange: number;
  measured: number;
  duration: number;
  timed: number;
  done: number;
  failed: number;
  pending: number;
  requested: number;
  confirmed: number;
  removedOnline: number;
  mailChanges: number;
};
export const empty = (): Values => ({
  count: 0,
  bytes: 0,
  files: 0,
  driveChange: 0,
  measured: 0,
  duration: 0,
  timed: 0,
  done: 0,
  failed: 0,
  pending: 0,
  requested: 0,
  confirmed: 0,
  removedOnline: 0,
  mailChanges: 0,
});
type RecordSet = Partial<Record<Code, Values>>;
export type Ledger = {
  version: 1;
  since: number;
  days: Record<string, RecordSet>;
};
export const initial = (since = Date.now()): Ledger => ({
  version: 1,
  since,
  days: {},
});
export const dayKey = (t: number) => {
  const d = new Date(t);
  return [
    String(d.getFullYear()),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
export function monthKey(t: number, offset = 0) {
  const d = new Date(t);
  return dayKey(
    new Date(d.getFullYear(), d.getMonth() + offset, 1).getTime(),
  ).slice(0, 7);
}
const finite = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) ? n : 0;
const amount = (n: unknown) => Math.max(0, finite(n));
const fields = Object.keys(empty()) as (keyof Values)[];
function add(old: Values | undefined, v: Values, sign: number) {
  const out = empty();
  for (const field of fields) {
    const value = finite(old?.[field]) + sign * finite(v[field]);
    out[field] = field === "driveChange" ? value : Math.max(0, value);
  }
  return out;
}
export function counted(e: Operation): Values {
  const total = empty();
  total.count = 1;
  const results = e.rows ?? [];
  if (!results.length) {
    if (e.failed) total.failed++;
    else total.done++;
  }
  for (const r of results) {
    const n = amount(r.count) || 1;
    if (r.status === "pending") total.pending += n;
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
      total.done += n;
    else total.failed += n;
  }
  if (e.source?.action === "local") {
    total.requested = amount(e.requested);
    total.confirmed = amount(e.confirmed);
  } else if (e.source?.action === "remote") total.removedOnline = total.done;
  else if (e.source?.action === "mail") total.mailChanges = total.done;
  else {
    total.bytes = amount(e.bytes);
    total.files = amount(e.files);
    const measurements =
      e.volumes?.filter(
        (v) => Number.isFinite(v.before) && Number.isFinite(v.after),
      ) ?? [];
    if (measurements.length) {
      total.measured = 1;
      total.driveChange = measurements.reduce(
        (n, v) => n + v.after - v.before,
        0,
      );
    }
  }
  if (
    typeof e.elapsed === "number" &&
    Number.isFinite(e.elapsed) &&
    e.elapsed >= 0
  ) {
    total.duration = Math.round(e.elapsed);
    total.timed = 1;
  }
  return total;
}
export function include(
  ledger: Ledger,
  entry: Operation,
  sign: 1 | -1 = 1,
): Ledger {
  const key = dayKey(entry.t);
  const code: Code =
    entry.code && operations.includes(entry.code) ? entry.code : "other";
  const day = ledger.days[key] ?? {};
  return {
    ...ledger,
    days: {
      ...ledger.days,
      [key]: { ...day, [code]: add(day[code], counted(entry), sign) },
    },
  };
}
export function prune(old: Ledger, days: number, now = Date.now()): Ledger {
  const cutoff = now - days * 86400000;
  const first = dayKey(cutoff),
    last = dayKey(now);
  const data: Ledger["days"] = {};
  for (const [key, day] of Object.entries(old.days)) {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(key) ||
      key < first ||
      key > last ||
      typeof day !== "object" ||
      day == null
    )
      continue;
    const set: RecordSet = {};
    for (const code of operations) {
      if (day[code]) set[code] = add(undefined, day[code]!, 1);
    }
    data[key] = set;
  }
  return {
    version: 1,
    since: Math.max(cutoff, Math.min(now, finite(old.since) || now)),
    days: data,
  };
}
export function month(ledger: Ledger, key: string, now = Date.now()) {
  let total = empty();
  const groups: RecordSet = {};
  for (const [day, values] of Object.entries(ledger.days)) {
    if (day.slice(0, 7) !== key) continue;
    for (const code of operations) {
      const entry = values[code];
      if (entry) {
        total = add(total, entry, 1);
        groups[code] = add(groups[code], entry, 1);
      }
    }
  }
  const [y, m] = key.split("-").map(Number);
  const start = new Date(y, m - 1, 1).getTime(),
    end = new Date(y, m, 1).getTime();
  return {
    total,
    groups,
    partial: now < end || ledger.since > start,
    start,
    known: ledger.since < end && now >= start,
  };
}
