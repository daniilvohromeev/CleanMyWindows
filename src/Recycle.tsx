import { fileGlyph } from "./fileGlyph";
import { useEffect, useRef, useState } from "react";
import { call, size, date, type Outcome } from "./api";
import { tr, locale } from "./i18n";
import { DriveGlyph, FolderGlyph } from "./StorageArt";
import { CheckCircle2, RefreshCw, Search, Trash2, AlertCircle } from "./Glyphs";
import { Sheet } from "./Safety";
import { ScrollBox } from "./Controls";

type Bin = { source: string; drive: string; bytes: number; count: number };
type Deleted = {
  id: string;
  drive: string;
  source: string;
  name: string;
  removed: number;
  bytes: number;
  folder: boolean;
};
function BinItemIcon({ item }: { item: Deleted }) {
  if (item.folder) return <FolderGlyph />;
  const Icon = fileGlyph(item.name);
  return <Icon size={20} />;
}
type Review = { rows: Deleted[]; skipped: number };
const bytes = (rows: { bytes: number }[]) =>
  rows.reduce((n, r) => n + r.bytes, 0);
const route = (item: Deleted) =>
  item.source.replace(/[\\/]$/, "") + "\\" + item.name;
type Result = { label: string; error?: string; count?: number };
export function Recycle({
  binSource,
  lock,
  done,
  notify,
}: {
  binSource?: string;
  lock: (v: boolean) => void;
  done: import("./Resources").ToolProps["done"];
  notify: (msg: string) => void;
}) {
  const [items, set] = useState<Review>();
  const [drives, volumes] = useState<Bin[]>([]);
  const [busy, work] = useState(true);
  const [mode, show] = useState<"drives" | "items">("drives");
  const [selected, select] = useState(new Set<string>());
  const [pending, ask] = useState<(Bin | Deleted)[]>();
  const [summary, report] = useState<Result[]>();
  const [query, search] = useState("");
  const [limit, more] = useState(60);
  const [error, warn] = useState("");
  const halt = useRef(false);
  const [stopping, stop] = useState(false);
  const title = tr("Корзина Windows");
  async function refresh(next = mode) {
    work(true);
    lock(true);
    warn("");
    select(new Set());
    more(60);
    try {
      const bins = await call<Bin[]>("bin_list");
      const scoped = bins.filter((d) => !binSource || d.source === binSource);
      volumes(scoped);
      if (binSource && !scoped.length) {
        set(undefined);
        throw tr(
          "Диск или папка недоступны. Подключите устройство и повторите проверку.",
        );
      }
      if (next === "items") {
        const entries = await call<Review>("bin_items");
        set({
          ...entries,
          rows: entries.rows.filter(
            (row) => !binSource || row.drive === binSource,
          ),
        });
      } else set(undefined);
    } catch (e) {
      warn(String(e));
    } finally {
      work(false);
      lock(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const filtered =
    items?.rows.filter((f) =>
      route(f).toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  const chosen =
    mode === "items"
      ? filtered.filter((f) => selected.has(f.id))
      : drives.filter((d) => selected.has(d.source));
  function toggle(id: string) {
    const s = new Set(selected);
    if (s.has(id)) s.delete(id);
    else s.add(id);
    select(s);
  }
  async function clear() {
    if (!pending || busy) return;
    work(true);
    lock(true);
    stop(false);
    halt.current = false;
    const started = performance.now();
    const results: Result[] = [];
    let measurements: Outcome["volumes"];
    try {
      if (mode === "items") {
        const entries = pending as Deleted[];
        const response = await call<Outcome>("bin_remove", {
          ids: entries.map((f) => f.id),
        });
        measurements = response.volumes;
        const removed = new Set(response.success);
        for (const entry of entries)
          results.push({
            label: route(entry),
            count: 1,
            error: removed.has(entry.id)
              ? undefined
              : tr("Завершение не подтверждено"),
          });
      } else {
        for (const b of pending as Bin[]) {
          if (halt.current) {
            results.push({ label: b.drive, error: tr("Не проверялось") });
            continue;
          }
          try {
            const next = await call<Bin>("empty_bin", { source: b.source });
            results.push({
              label: b.drive,
              count: Math.max(0, b.count - next.count),
              error: next.count ? tr("Завершение не подтверждено") : undefined,
            });
          } catch (e) {
            results.push({ label: b.drive, error: String(e) });
          }
        }
      }
    } catch (e) {
      results.push({ label: title, error: String(e) });
    } finally {
      const total = results.reduce(
        (n, r) => n + (r.error ? 0 : (r.count ?? 0)),
        0,
      );
      const detail =
        tr("Удалено ") +
        total +
        (results.some((r) => r.error)
          ? ", " + tr("Пропущено ") + results.filter((r) => r.error).length
          : "");
      done(title, detail, measurements, {
        code: "recycle",
        elapsed: performance.now() - started,
        rows: results.map((r) => ({
          kind: "bins",
          bytes: 0,
          status: r.error ? "unconfirmed" : "ok",
          count: r.error ? 1 : (r.count ?? 1),
        })),
      });
      notify(detail);
      ask(undefined);
      report(results);
      await refresh();
    }
  }
  return (
    <>
      <div className="tools">
        <div className="tabs">
          <button
            className={mode === "drives" ? "on" : ""}
            disabled={busy}
            onClick={() => {
              show("drives");
              refresh("drives");
            }}
          >
            {tr("По дискам")}
          </button>
          <button
            className={mode === "items" ? "on" : ""}
            disabled={busy}
            onClick={() => {
              show("items");
              refresh("items");
            }}
          >
            {tr("Содержимое корзины")}
          </button>
        </div>
        {mode === "items" && (
          <label className="search">
            <Search size={16} />
            <input
              aria-label={tr("Поиск по пути")}
              placeholder={tr("Поиск по пути")}
              value={query}
              onChange={(e) => {
                search(e.target.value);
                more(60);
              }}
            />
          </label>
        )}
        <button className="soft" onClick={() => refresh()} disabled={busy}>
          <RefreshCw size={16} className={busy ? "spin" : ""} />
          {tr("Обновить")}
        </button>
      </div>
      <small>
        {tr(
          "Здесь только файлы, уже помещённые в корзину Windows. Письма и вложения в почтовых ящиках не затрагиваются.",
        )}
      </small>
      {error && <p className="warn">{error}</p>}
      {!!items?.skipped && (
        <small>
          {tr("Пропущено ")}
          {items.skipped}
        </small>
      )}
      <ScrollBox label={title}>
        {mode === "items"
          ? filtered.slice(0, limit).map((f) => (
              <label
                key={f.id}
                className="line bulkRow binItem"
                title={route(f)}
              >
                <input
                  type="checkbox"
                  checked={selected.has(f.id)}
                  onChange={() => toggle(f.id)}
                  disabled={busy}
                  aria-label={route(f)}
                />
                <BinItemIcon item={f} />
                <span className="text">
                  <b>{f.name}</b>
                  <small>{f.source}</small>
                </span>
                <small>{date(f.removed)}</small>
                <b>{size(f.bytes)}</b>
              </label>
            ))
          : drives.map((b) => (
              <div className="line bulkRow" key={b.source}>
                <input
                  type="checkbox"
                  aria-label={tr("Выбрать диск") + " " + b.drive}
                  disabled={busy || !b.count}
                  checked={selected.has(b.source)}
                  onChange={() => toggle(b.source)}
                />
                <DriveGlyph size={31} />
                <span className="text">
                  <b>{b.drive}</b>
                  <small>
                    {tr("Объектов ")}
                    {b.count.toLocaleString(locale())}
                  </small>
                </span>
                <b>{size(b.bytes)}</b>
                <button
                  className="soft"
                  onClick={() => ask([b])}
                  aria-label={tr("Очистить") + " " + b.drive}
                  disabled={busy || !b.count}
                >
                  {tr("Очистить")}
                </button>
              </div>
            ))}
        {mode === "items" && filtered.length > limit && (
          <button className="soft" onClick={() => more(limit + 60)}>
            {tr("Показать ещё")}
          </button>
        )}
        {!(mode === "items" ? filtered : drives).length && (
          <div className="empty">
            {busy
              ? tr("Получаем сведения…")
              : error
                ? tr("Нет данных")
                : tr("Нет записей")}
          </div>
        )}
      </ScrollBox>
      <footer>
        <b>
          {chosen.length ? (
            <>
              {tr("Выбрано ")}
              {chosen.length}{" "}
              <span className="readout">{size(bytes(chosen))}</span>
            </>
          ) : selected.size > 0 ? (
            tr("Выбор скрыт фильтром")
          ) : (
            tr("Ничего не выбрано")
          )}
        </b>
        {!!selected.size && (
          <button className="link" onClick={() => select(new Set())}>
            {tr("Снять выбор")}
          </button>
        )}
        <button
          className="soft danger"
          disabled={busy || !chosen.length}
          onClick={() => ask(chosen)}
        >
          <Trash2 size={16} />
          {tr("Удалить навсегда")}
        </button>
      </footer>
      {pending && (
        <Sheet
          title={
            mode === "items"
              ? tr("Удалить выбранные файлы?")
              : tr("Очистить выбранные корзины?")
          }
          close={() => ask(undefined)}
          busy={busy}
          wide
          actions={
            busy ? (
              pending.length > 1 && mode === "drives" ? (
                <button
                  className="soft"
                  disabled={stopping}
                  onClick={() => {
                    halt.current = true;
                    stop(true);
                  }}
                >
                  {tr("Остановить после этого диска")}
                </button>
              ) : (
                <span>{tr("Обработка…")}</span>
              )
            ) : (
              <>
                <button className="soft" onClick={() => ask(undefined)}>
                  {tr("Отмена")}
                </button>
                <button className="soft danger" onClick={clear}>
                  {tr("Удалить навсегда")}
                </button>
              </>
            )
          }
        >
          <p>
            {mode === "drives"
              ? tr(
                  "Windows запросит подтверждение для каждого диска. Все объекты в этих корзинах будут удалены безвозвратно.",
                )
              : tr(
                  "Сверим исходный путь, имя, дату удаления и размер каждого объекта. Windows может запросить дополнительное подтверждение.",
                )}
          </p>
          {pending.map((row) => (
            <div className="line" key={"id" in row ? row.id : row.source}>
              <span className="text">
                <b>{"name" in row ? route(row) : row.drive}</b>
              </span>
              <b>{size(row.bytes)}</b>
            </div>
          ))}
        </Sheet>
      )}
      {summary && (
        <Sheet title={title} wide close={() => report(undefined)}>
          {summary.map((r, i) => (
            <div className="line" key={i}>
              {r.error ? <AlertCircle size={20} /> : <CheckCircle2 size={20} />}
              <span className="text">
                <b>{r.label}</b>
                <small>{r.error || tr("Удалено ") + r.count}</small>
              </span>
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}
