// Window-local activity only. Keep navigation independent of the current
// screen, history retention and the language used for an operation's title.
export type Phase = "working" | "ready" | "done";
export type Mark = { phase: Phase; fraction?: number };
type Terminal = Exclude<Phase, "working"> | "clear";

type Marks = Partial<Record<string, Mark>>;

export function createJobs() {
  let marks: Marks = {};
  const observers = new Set<() => void>();
  const owners = new Map<string, symbol>();
  const update = (keys: string[], value: Mark | undefined) => {
    if (!keys.length) return;
    const next = { ...marks };
    for (const key of keys) {
      if (value) next[key] = value;
      else delete next[key];
    }
    marks = next;
    for (const observer of observers) observer();
  };
  function set(keys: string[], phase: Terminal) {
    update(
      keys.filter((k) => !owners.has(k)),
      phase === "clear" ? undefined : { phase },
    );
  }
  function begin(sections: string[]) {
    const keys = [...new Set(sections)];
    const owner = Symbol();
    for (const k of keys) owners.set(k, owner);
    update(keys, { phase: "working" });
    const active = () => keys.filter((k) => owners.get(k) === owner);
    return {
      progress(completed: number, total: number, section?: string) {
        if (!(
          total > 0 &&
          completed >= 0 &&
          Number.isFinite(completed) &&
          Number.isFinite(total)
        ))
          return;
        const fraction = Math.min(completed / total, 1);
        update(
          active().filter(
            (k) =>
              (!section || k === section) &&
              fraction > (marks[k]?.fraction ?? -1),
          ),
          { phase: "working", fraction },
        );
      },
      finish(result: Terminal | ((key: string) => Terminal)) {
        const finished = active();
        for (const k of finished) owners.delete(k);
        if (typeof result === "string") set(finished, result);
        else for (const k of finished) set([k], result(k));
      },
    };
  }
  return {
    subscribe(callback: () => void) {
      observers.add(callback);
      return () => {
        observers.delete(callback);
      };
    },
    snapshot: () => marks,
    // Check an asynchronous receipt only against the operation that created it.
    receipt(key: string) {
      const original = marks[key];
      return (result: Terminal) => {
        if (original?.phase === "ready" && marks[key] === original)
          set([key], result);
      };
    },
    begin,
    set,
    clearReviews() {
      set(
        Object.keys(marks).filter(
          (k) =>
            marks[k]?.phase === "ready" &&
            ["smart", "clean", "privacy", "files", "cloud"].includes(k),
        ),
        "clear",
      );
    },
  };
}
export const jobs = createJobs();

// Only intentional, finite operations have an outcome. Background polls,
// opening a panel and accepting an asynchronous request are not completion.
const commands: Record<string, string> = {
  analyze_disk: "space",
  disk_delete: "space",
  find_remnants: "files",
  delete_remnants: "files",
  upgrade_package: "apps",
  store_apply: "apps",
  update_apply: "apps",
  startup_change: "speed",
  background_change: "speed",
  removable_delete: "speed",
  flush_dns: "speed",
  permission_change: "privacy",
  wifi_forget: "privacy",
  remove_recent: "privacy",
  empty_bin: "tools",
  bin_remove: "tools",
  clean_assets: "tools",
  model_remove: "tools",
  studio_remove: "tools",
  mail_apply: "tools",
  online_trash: "cloud",
  install_update: "settings",
};
export function commandSection(cmd: string, data: Record<string, unknown>) {
  if (cmd === "apply" && data.action === "photo_delete") return "files";
  return Object.hasOwn(commands, cmd) ? commands[cmd] : undefined;
}
export function commandResult(cmd: string, value: unknown): Terminal {
  const result = value as
    | {
        pending?: boolean | unknown[];
        restart?: boolean;
        failed?: number;
        error?: string;
        skipped?: number;
        count?: number;
        lines?: { status: string; selected: boolean }[];
      }
    | undefined;
  if (cmd === "disk_delete" && result?.error) return "ready";
  if (cmd === "analyze_disk") return "ready";
  if (cmd === "find_remnants")
    return (value as { files?: unknown[] })?.files?.length ? "ready" : "done";
  if (cmd === "upgrade_package" || cmd === "store_apply")
    return value === "updated" ? "done" : "ready";
  if (cmd === "update_apply") return value === "installed" ? "done" : "ready";
  if (cmd === "install_update") return "clear";
  if (cmd === "empty_bin") return result?.count === 0 ? "done" : "ready";
  if (cmd === "background_change") {
    const rows = Object.values(value ?? {});
    return rows.length && rows.every((v) => v === "ok") ? "done" : "ready";
  }
  if (cmd === "mail_apply")
    return Array.isArray(value) &&
      value.length > 0 &&
      value.every((v) => !v.error)
      ? "done"
      : "ready";
  if (
    cmd === "uninstall" &&
    (result?.lines?.some(
      (r) =>
        r.status === "new" ||
        (r.selected && !["native", "cleaned"].includes(r.status)),
    ) ||
      result?.skipped ||
      result?.restart)
  )
    return "ready";
  const pending = Array.isArray(result?.pending)
    ? result.pending.length
    : result?.pending;
  return result?.failed || pending ? "ready" : "done";
}
