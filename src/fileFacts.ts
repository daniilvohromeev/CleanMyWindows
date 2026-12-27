import { useEffect, useState } from "react";
import { call, type Item, type Product } from "./api";
import { tr, locale } from "./i18n";

export type Setup = {
  id: string;
  kind: string;
  product: string;
  version: string;
  publisher: string;
  mounted: boolean | null;
  installed?: string;
};
export type Grouping = "folder" | "volume" | "age" | "origin";
export type ClockKey = "modified" | "created" | "accessed";
export const types = () => ({
  modified: tr("Изменено"),
  created: tr("Создан"),
  accessed: tr("Метка доступа Windows"),
});
export const fileDate = (i: Item, k: ClockKey) =>
  k === "modified" ? i.modified / 1e6 : i[k];
export const sourceName = (i: Item) => i.origin || tr("Источник неизвестен");
export function recentCutoff(t: number) {
  const d = new Date(t);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - 3);
  d.setDate(
    Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()),
  );
  return d.valueOf();
}
export const isDownload = (i: Item) =>
  i.kind === "downloads" || i.known === "downloads";
export const isArchive = (i: Item) => /\.(?:iso|img)$/i.test(i.path);
export const checkable = (i: Item) =>
  isArchive(i) ||
  /\.(?:msi|msix|msixbundle|appxbundle|appx|exe)$/i.test(i.path);
export const verified = (s?: Setup) =>
  !!s && ["setup", "msi", "package"].includes(s.kind);
export function band(f: Item, mode: Grouping, clock: ClockKey) {
  if (mode === "origin") return sourceName(f);
  if (mode === "volume") {
    const mb = f.size / 1024 ** 2;
    return mb < 10
      ? tr("Менее 10 МБ")
      : mb < 100
        ? tr("От 10 до 100 МБ")
        : mb < 1024
          ? tr("От 100 МБ до 1 ГБ")
          : tr("От 1 ГБ");
  }
  const date = fileDate(f, clock);
  if (!date) return tr("Дата неизвестна");
  const days = (Date.now() - date) / 86400000;
  return days < 30
    ? tr("Меньше 30 дней")
    : days < 180
      ? tr("От 30 до 180 дней")
      : days < 365
        ? tr("От 180 до 365 дней")
        : tr("Год и больше");
}
export function compareItems(
  a: Item,
  b: Item,
  sort: string,
  up: boolean,
  clock: ClockKey,
) {
  const base = (i: Item) => i.path.split(/[\\/]/).at(-1) ?? "";
  const collate = (l: string, r: string) =>
    l.localeCompare(r, locale(), { numeric: true });
  const l = fileDate(a, clock),
    r = fileDate(b, clock);
  if (sort === "date" && (!l || !r)) return Number(!!r) - Number(!!l);
  const diff =
    sort === "name"
      ? collate(base(a), base(b))
      : sort === "path"
        ? collate(a.path, b.path)
        : sort === "date"
          ? (l ?? 0) - (r ?? 0)
          : a.size - b.size;
  return (diff || collate(a.path, b.path)) * (up ? 1 : -1);
}
export function useInstallers(
  files: Item[],
  enabled: boolean,
  products?: Product[],
) {
  const [info, store] = useState<Map<string, Setup>>(new Map());
  const [busy, reading] = useState(false),
    [error, warn] = useState("");
  const [retry, repeat] = useState(0);
  useEffect(() => {
    let current = true;
    if (!enabled) return;
    const ids = files.filter(checkable).map((i) => i.id);
    async function read() {
      reading(true);
      warn("");
      try {
        const result = new Map<string, Setup>();
        for (let i = 0; i < ids.length && current; i += 100) {
          const { items } = await call<{ items: Setup[] }>("installer_info", {
            ids: ids.slice(i, i + 100),
          });
          for (const row of items) {
            const existing = products?.filter(
              (p) =>
                row.product &&
                row.publisher &&
                p.name.toLowerCase() === row.product.toLowerCase() &&
                p.publisher.toLowerCase() === row.publisher.toLowerCase(),
            );
            result.set(row.id, {
              ...row,
              installed:
                existing?.length === 1 ? existing[0].version : undefined,
            });
          }
        }
        if (current) store(result);
      } catch (e) {
        if (current) warn(String(e));
      } finally {
        if (current) reading(false);
      }
    }
    void read();
    return () => {
      current = false;
    };
  }, [enabled, files, products, retry]);
  return { info, busy, error, retry: () => repeat((n) => n + 1) };
}
export function setupLabel(row?: Setup) {
  if (!row) return tr("Ожидает проверки");
  if (row.kind === "image" || row.kind === "recovery")
    return row.kind === "recovery"
      ? tr("Возможный образ восстановления")
      : row.mounted === true
        ? tr("Образ подключён")
        : row.mounted === false
          ? tr("Образ не подключён")
          : tr("Подключение не подтверждено");
  if (!verified(row)) return tr("Назначение не подтверждено");
  return [
    row.product || tr("Установщики"),
    row.version,
    row.installed ? tr("Установлена версия") + " " + row.installed : "",
  ]
    .filter(Boolean)
    .join(" ");
}
