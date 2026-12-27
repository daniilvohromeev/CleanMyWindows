import { tr, locale } from "./i18n";
import { invoke, isTauri } from "@tauri-apps/api/core";
export const preview = import.meta.env.DEV && !isTauri();
export type Item = {
  cloud?: { root: string; status: string };
  id: string;
  path: string;
  kind: string;
  size: number;
  modified: number;
  group: number | null;
  staged: number | null;
};
export type Info = {
  disk: string;
  total: number;
  free: number;
  ram: number;
  available: number;
  cpu: number | null;
  apps: {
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
};
export type Report = {
  source?: import("./Storage").Source;
  coverage?: Coverage[];
  folders?: Record<string, string>;
  files: Item[];
  skipped: number;
  checked: number;
  limited: boolean;
};
export type Outcome = {
  before?: number | null;
  after?: number | null;
  success: string[];
  failed: number;
  errors?: Record<string, string>;
};
export const call = async <T>(
  cmd: string,
  data: Record<string, unknown> = {},
): Promise<T> => {
  try {
    if (import.meta.env.DEV && preview)
      return (await (await import("./preview")).mock(cmd, data)) as T;
    return await invoke<T>(cmd, data);
  } catch (e) {
    throw tr(String(e));
  }
};
export const kinds: Record<string, string> = {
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
export function category(i: Item) {
  if (i.kind === "cloud") return "cloud";
  return ["logs", "graphics", "temp"].includes(i.kind)
    ? "clean"
    : ["chrome", "edge", "firefox", "brave"].includes(i.kind)
      ? "privacy"
      : "files";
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
export const sum = (a: { size: number }[]) => a.reduce((s, i) => s + i.size, 0);
export const date = (n: number) =>
  new Date(n).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

export type Product = Info["apps"][number];
export type Trace = {
  id: string;
  kind: string;
  path: string;
  count: number;
  size: number;
  details: string[];
};
export type AppReview = { token: string; groups: Trace[]; skipped: number };
export type RemovalResult = {
  pending: boolean;
  removed: number;
  remaining: string[];
  skipped: number;
};
