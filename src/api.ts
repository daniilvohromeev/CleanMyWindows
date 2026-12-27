import { invoke, isTauri } from "@tauri-apps/api/core";
export const preview = import.meta.env.DEV && !isTauri();
export type Item = {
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
export type Report = {
  folders?: Record<string,string>;
  files: Item[];
  skipped: number;
  checked: number;
  limited: boolean;
};
export type Outcome = { success: string[]; failed: number };
export const call = async <T>(
  cmd: string,
  data: Record<string, unknown> = {},
): Promise<T> => {
  if (import.meta.env.DEV && preview)
    return (await import("./preview")).mock(cmd, data) as Promise<T>;
  return invoke<T>(cmd, data);
};
export const kinds: Record<string, string> = {
  cloud: "OneDrive",
  temp: "Временные файлы",
  logs: "Отчёты о сбоях",
  graphics: "Кэш DirectX",
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  firefox: "Mozilla Firefox",
  brave: "Brave",
  downloads: "Загрузки",
  documents: "Документы",
  desktop: "Рабочий стол",
  pictures: "Изображения",
  videos: "Видео",
  music: "Музыка",
  hash: "Сравнение содержимого",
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
  if (!n) return "0 Б";
  const j = Math.min(4, Math.floor(Math.log(n) / Math.log(1024)));
  return (
    (n / 1024 ** j).toLocaleString("ru", { maximumFractionDigits: j ? 1 : 0 }) +
    " " +
    ["Б", "КБ", "МБ", "ГБ", "ТБ"][j]
  );
};
export const sum = (a: { size: number }[]) => a.reduce((s, i) => s + i.size, 0);
export const date = (n: number) =>
  new Date(n).toLocaleString("ru", {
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
