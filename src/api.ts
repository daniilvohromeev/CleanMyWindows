import { commandResult, commandSection, jobs } from "./jobs";
import rules from "./rules.json";
import { tr, locale } from "./i18n";
import { invoke, isTauri } from "@tauri-apps/api/core";
export const preview = import.meta.env.DEV && !isTauri();
export type Item = {
  created?: number;
  accessed?: number;
  known?: string;
  origin?: string;
  locked?: boolean;
  profile?: string;
  cloud?: {
    root: string;
    status: string;
    account: string;
    provider: string;
    local_bytes?: number;
  };
  id: string;
  path: string;
  kind: string;
  size: number;
  modified: number;
  group: number | null;
  staged: number | null;
};
export type Info = {
  broken?: string[];
  disk: string;
  total: number;
  free: number;
  ram: number;
  available: number;
  cpu: number | null;
  apps: {
    block?: string;
    id: string;
    name: string;
    publisher: string;
    size: number;
    version: string;
  }[];
  processes: { name: string; size: number }[];
  startup: string[];
  os: string;
  hostName: string;
};
export type Coverage = {
  kind: string;
  path: string;
  status: string;
  checked: number;
  skipped: number;
  excluded: number;
  candidates?: number;
};
export type Report = {
  days?: number;
  sync?: import("./CloudSources").CloudAccount;
  quick?: boolean;
  recycle?: number | null;
  attachments?: number | null;
  partial_mail?: boolean;
  disabled?: string[];
  limit?: number;
  source?: import("./Storage").Source;
  coverage?: Coverage[];
  folders?: Record<string, string>;
  files: Item[];
  skipped: number;
  checked: number;
  limited: boolean;
};
export type VolumeChange = { drive: string; before: number; after: number };
export type Outcome = {
  volumes?: VolumeChange[];
  before?: number | null;
  after?: number | null;
  success: string[];
  pending?: string[];
  confirmed?: Record<string, number>;
  failed: number;
  errors?: Record<string, string>;
};
export const call = async <T>(
  cmd: string,
  data: Record<string, unknown> = {},
): Promise<T> => {
  const started = performance.now();
  const section = commandSection(cmd, data);
  const job = section ? jobs.begin([section]) : undefined;
  let ok = false;
  try {
    const value =
      import.meta.env.DEV && preview
        ? ((await (await import("./preview")).mock(cmd, data)) as T)
        : await invoke<T>(cmd, data);
    job?.finish(commandResult(cmd, value));
    ok = true;
    return value;
  } catch (e) {
    job?.finish("clear");
    throw tr(String(e));
  } finally {
    window.dispatchEvent(
      new CustomEvent("cmw-timing", {
        detail: {
          action: cmd,
          ok,
          ms: Math.round(performance.now() - started),
        },
      }),
    );
  }
};
export const kinds: Record<string, string> = {
  ...Object.fromEntries(rules.rules.map((r) => [r.kind, r.owner])),
  cloud: "OneDrive",
  get location() {
    return tr("Выбранная папка");
  },
  get temp() {
    return tr("Временные файлы");
  },
  get logs() {
    return tr("Отчёты о сбоях");
  },
  get graphics() {
    return tr("Кэш DirectX");
  },
  code: "Visual Studio Code",
  cursor: "Cursor",
  vscodeInsiders: "VS Code Insiders",
  windsurf: "Windsurf",
  claude: "Claude",
  discord: "Discord",
  slack: "Slack",
  notion: "Notion",
  postman: "Postman",
  figma: "Figma",
  get reports() {
    return tr("Отчёты Windows");
  },
  obsidian: "Obsidian",
  signal: "Signal",
  discordPTB: "Discord PTB",
  discordCanary: "Discord Canary",
  vscodium: "VSCodium",
  chromeBeta: "Chrome Beta",
  edgeBeta: "Edge Beta",
  vivaldi: "Vivaldi",
  opera: "Opera",
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  firefox: "Mozilla Firefox",
  brave: "Brave",
  get downloads() {
    return tr("Загрузки");
  },
  get documents() {
    return tr("Документы");
  },
  get desktop() {
    return tr("Рабочий стол");
  },
  get pictures() {
    return tr("Изображения");
  },
  get videos() {
    return tr("Видео");
  },
  get music() {
    return tr("Музыка");
  },
  get hash() {
    return tr("Сравнение содержимого");
  },
};
export function groupFor(kind: string) {
  if (kind === "cloud") return "cloud";
  if (
    [
      "chrome",
      "edge",
      "brave",
      "firefox",
      "opera",
      "vivaldi",
      "chromeBeta",
      "edgeBeta",
    ].includes(kind)
  )
    return "privacy";
  if (
    [
      "downloads",
      "documents",
      "desktop",
      "pictures",
      "videos",
      "music",
      "location",
      "hash",
      "photos",
    ].includes(kind)
  )
    return "files";
  return "clean";
}
export function category(i: Item) {
  return groupFor(i.kind);
}
export const size = (n: number) => {
  if (!n) return tr("0 Б");
  const j = Math.min(4, Math.floor(Math.log(n) / Math.log(1024)));
  return (
    (n / 1024 ** j).toLocaleString(locale(), {
      maximumFractionDigits: j ? 1 : 0,
    }) +
    " " +
    [tr("Б"), tr("КБ"), tr("МБ"), tr("ГБ"), tr("ТБ")][j]
  );
};
export const canRelease = (item: Item) =>
  item.cloud?.status === "local" &&
  item.cloud.provider === "OneDrive" &&
  (item.cloud.local_bytes ?? 0) > 0;
export const releaseBytes = (items: Item[]) =>
  items.reduce((n, i) => n + (canRelease(i) ? i.cloud!.local_bytes! : 0), 0);
export const sum = (a: { size: number }[]) => a.reduce((s, i) => s + i.size, 0);
export const date = (n: number) =>
  new Date(n).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export type Product = Info["apps"][number];
export type Part = { id: string; size: number; purpose: string };
export type Trace = {
  parts?: Part[];
  id: string;
  kind: string;
  path: string;
  count: number;
  size: number;
  details: string[];
};
export type AppReview = {
  method: string | null;
  machine?: boolean;
  token: string;
  groups: Trace[];
  skipped: number;
  withheld?: { path: string; reason: string; target?: string }[];
};
export type RemovalLine = {
  id: string;
  status: string;
  path: string;
  size: number;
  selected: boolean;
};
export type RemovalResult = {
  restart?: boolean;
  lines?: RemovalLine[];
  pending: boolean;
  removed: number;
  remaining: string[];
  skipped: number;
};
