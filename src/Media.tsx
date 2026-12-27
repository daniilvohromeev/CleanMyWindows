import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  File,
  Images,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { call, size, sum, type Item, type Outcome } from "./api";
import { locale, tr } from "./i18n";
import { Sheet } from "./Safety";
import { ScrollBox } from "./Controls";
import "./media.css";

type Reference = { id: string; path: string; token?: string };
type Preview = {
  width?: number;
  height?: number;
  size: number;
  modified: number;
  image?: string;
  text?: string;
  message?: string;
  truncated: boolean;
};
type ImageMatch = { id: string; width: number; height: number };
type Comparison = {
  groups: ImageMatch[][];
  checked: number;
  skipped: number;
  limited: boolean;
};
type View = { group: Reference[]; index: number };
export const Look = createContext<
  (file: Reference, group?: Reference[]) => void
>(() => {});
const leaf = (p: string) => p.split(/[\\/]/).at(-1) ?? p;

export function useLook() {
  const [view, set] = useState<View>();
  function open(file: Reference, group?: Reference[]) {
    const index = group?.findIndex((i) => i.id === file.id) ?? -1;
    set(index < 0 || !group ? { group: [file], index: 0 } : { group, index });
  }
  return {
    open,
    modal: view && <Viewer view={view} close={() => set(undefined)} />,
  };
}
function Viewer({ view, close }: { view: View; close: () => void }) {
  const [index, focus] = useState(view.index);
  const item = view.group[index];
  const [data, setData] = useState<Preview>();
  const [error, warn] = useState("");
  const move = (by: number) => {
    setData(undefined);
    warn("");
    focus((i) => Math.max(0, Math.min(view.group.length - 1, i + by)));
  };
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        void call<Preview>("preview_file", {
          id: item.id,
          token: item.token ?? null,
          thumb: false,
        })
          .then((p) => {
            if (current) setData(p);
          })
          .catch((e) => {
            if (current) warn(String(e));
          }),
      60,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [item]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented) return;
      if (e.key === "ArrowLeft" && index > 0) {
        e.preventDefault();
        move(-1);
      }
      if (e.key === "ArrowRight" && index < view.group.length - 1) {
        e.preventDefault();
        move(1);
      }
      if (e.key === " " && !e.repeat) {
        e.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [view, index, close]);
  return (
    <Sheet
      title={tr("Быстрый просмотр")}
      wide
      close={close}
      actions={
        <>
          {view.group.length > 1 && (
            <>
              <button
                className="plain"
                aria-label={tr("Назад")}
                disabled={!index}
                onClick={() => move(-1)}
              >
                <ChevronLeft size={17} />
              </button>
              <span>
                {index + 1}
                {tr(" из ")}
                {view.group.length}
              </span>
              <button
                className="plain"
                aria-label={tr("Вперёд")}
                disabled={index >= view.group.length - 1}
                onClick={() => move(1)}
              >
                <ChevronRight size={17} />
              </button>
            </>
          )}
          <button className="soft" onClick={close}>
            {tr("Закрыть")}
          </button>
        </>
      }
    >
      <div className="look" aria-live="polite">
        <div className="lookContent">
          {error ? (
            <p className="warn">{error}</p>
          ) : !data ? (
            <span>{tr("Загрузка…")}</span>
          ) : data.image ? (
            <img src={data.image} alt={leaf(item.path)} />
          ) : data.text != null ? (
            <pre>{data.text}</pre>
          ) : (
            <>
              <File size={48} />
              <p>{tr(data.message ?? "")}</p>
            </>
          )}
        </div>
        <div className="lookInfo">
          <b>{leaf(item.path)}</b>
          <small>{item.path}</small>
          {data && (
            <small>
              {size(data.size)}
              {data.width
                ? " · " + data.width + " × " + data.height
                : ""} · {new Date(data.modified / 1e6).toLocaleString(locale())}
              {data.truncated ? tr(" · Показано начало файла") : ""}
            </small>
          )}
        </div>
      </div>
    </Sheet>
  );
}
export function InspectButton({
  item,
  group,
}: {
  item: Reference;
  group?: Reference[];
}) {
  const open = useContext(Look);
  return (
    <button
      className="plain"
      aria-label={tr("Быстрый просмотр") + " · " + item.path}
      title={tr("Быстрый просмотр · Пробел")}
      onClick={() => open(item, group)}
    >
      <Eye size={17} />
    </button>
  );
}

// Constrain decoding to two images at once, dropping off-screen requests.
let working = 0;
const queue: (() => Promise<void>)[] = [];
function pump() {
  while (working < 2 && queue.length) {
    working++;
    void queue.shift()!().finally(() => {
      working--;
      pump();
    });
  }
}
function Thumbnail({ item }: { item: Item }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, set] = useState("");
  useEffect(() => {
    let active = true;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        queue.push(async () => {
          if (!active) return;
          try {
            const data = await call<Preview>("preview_file", {
              id: item.id,
              token: null,
              thumb: true,
            });
            if (active) set(data.image ?? "");
          } catch {
            /* The full preview shows the file error. */
          }
        });
        pump();
      },
      { rootMargin: "200px" },
    );
    observer.observe(ref.current!);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [item.id]);
  return (
    <span className="thumb" ref={ref}>
      {url ? <img alt="" src={url} /> : <Images size={28} />}
    </span>
  );
}
export function Similar({
  files,
  progress,
  lock,
  complete,
  notify,
}: {
  files: Item[];
  progress: [number, string];
  lock: (on: boolean) => void;
  complete: (r: Outcome, items: Item[]) => void;
  notify: (e: unknown) => void;
}) {
  const [busy, working] = useState<"scan" | "remove">();
  const [report, set] = useState<Comparison>();
  const [chosen, select] = useState(new Set<string>());
  const [limit, more] = useState(12);
  const [confirm, ask] = useState(false);
  const [query, search] = useState("");
  const open = useContext(Look);
  const byId = new Map(files.map((i) => [i.id, i]));
  const groups = (report?.groups ?? [])
    .map((g) =>
      g.flatMap((m) => {
        const f = byId.get(m.id);
        return f ? [{ ...m, file: f }] : [];
      }),
    )
    .filter((g) => g.length > 1);
  const matched = groups.filter((g) =>
    g.some((m) =>
      m.file.path.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  const selected = matched.flatMap((group) =>
    group
      .filter(
        (m) =>
          chosen.has(m.id) &&
          m.file.path.toLowerCase().includes(query.trim().toLowerCase()),
      )
      .map((m) => m.file),
  );
  async function run(remove = false) {
    if (busy) return;
    lock(true);
    working(remove ? "remove" : "scan");
    ask(false);
    try {
      if (remove) {
        const ids = selected.map((f) => f.id);
        if (!ids.length) return;
        const result = await call<Outcome>("apply", { action: "delete", ids });
        complete(result, selected);
      } else {
        const result = await call<Comparison>("compare_photos");
        set(result);
        search("");
        more(12);
      }
      select(new Set());
    } catch (e) {
      notify(e);
    } finally {
      working(undefined);
      lock(false);
    }
  }
  if (busy)
    return (
      <div className="empty analysisProgress">
        <Images size={30} />
        <h3>
          {busy === "scan" ? tr("Сравниваем изображения") : tr("Удаляем…")}
        </h3>
        {busy === "scan" && (
          <>
            <span>
              {tr("Проверено файлов · ")}
              {progress[1] === "photos" ? progress[0] : 0}
            </span>
            <div className="sweep" />
            <button className="soft" onClick={() => call("stop")}>
              {tr("Остановить")}
            </button>
          </>
        )}
      </div>
    );
  if (!report)
    return (
      <div className="empty visualScan">
        <Images size={42} />
        <h3>{tr("Похожие снимки")}</h3>
        <p>
          {tr(
            "Сравним изображения в выбранных папках на этом ПК. Масштабированные версии и близкие кадры появятся группами. Удаление только по вашему выбору.",
          )}
        </p>
        <button className="soft accent" onClick={() => run()}>
          {tr("Сравнить фотографии")}
        </button>
        <small>{tr("До 8 000 изображений · до 32 МБ и 24 Мп каждое")}</small>
      </div>
    );
  return (
    <>
      <div className="tools">
        <b>
          {tr("Групп")} · {matched.length}
        </b>
        <label className="search">
          <input
            aria-label={tr("Поиск по пути")}
            placeholder={tr("Поиск по пути")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <button className="soft" onClick={() => run()}>
          {tr("Сравнить снова")}
        </button>
      </div>
      <small>
        {tr("Проверено файлов: ")}
        {report.checked}
        {tr(" · Пропущено: ")}
        {report.skipped}
        {report.limited ? tr(" · Достигнут лимит") : ""} ·{" "}
        {tr("Сходство приблизительное. Отметьте только лишние кадры.")}
      </small>
      <ScrollBox label={tr("Похожие снимки")}>
        {!matched.length && <div className="empty">{tr("Нет совпадений")}</div>}
        {matched.slice(0, limit).map((g, n) => {
          const list = g.map((m) => m.file);
          const left = g.filter((m) => !chosen.has(m.id)).length;
          return (
            <div key={g[0].id} className="photoGroup">
              <b>
                {tr("Серия")} {n + 1} · {g.length} · {size(sum(list))}
              </b>
              <div className="photoGrid">
                {g.map((m, i) => {
                  const checked = chosen.has(m.id);
                  const disabled =
                    (!checked && (left <= 1 || !!m.file.group)) ||
                    !m.file.path
                      .toLowerCase()
                      .includes(query.trim().toLowerCase());
                  return (
                    <div
                      key={m.id}
                      className={"photoTile" + (checked ? " selected" : "")}
                    >
                      <button
                        className="photoOpen"
                        aria-label={
                          tr("Быстрый просмотр") + " · " + m.file.path
                        }
                        onClick={() => open(m.file, list)}
                        title={m.file.path}
                      >
                        <Thumbnail item={m.file} />
                      </button>
                      <label title={m.file.path}>
                        <input
                          aria-label={m.file.path}
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={(e) => {
                            const ids = new Set(chosen);
                            if (e.target.checked) ids.add(m.id);
                            else ids.delete(m.id);
                            select(ids);
                          }}
                        />
                        <span className="text">
                          <b>{leaf(m.file.path)}</b>
                          <small>
                            {m.width} × {m.height} · {size(m.file.size)}
                          </small>
                        </span>
                      </label>
                      {m.file.group ? (
                        <small>{tr("Точные копии — в «Дубликатах»")}</small>
                      ) : (
                        i === 0 && <small>{tr("Наибольшее разрешение")}</small>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {matched.length > limit && (
          <button className="soft" onClick={() => more(limit + 12)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
      <footer>
        <b>
          {tr("Выбрано: ")}
          {selected.length} · {size(sum(selected))}
        </b>
        {chosen.size > 0 && (
          <button className="link" onClick={() => select(new Set())}>
            {tr("Снять выбор")}
          </button>
        )}
        <button
          className="soft danger"
          disabled={!selected.length}
          onClick={() => ask(true)}
        >
          <Trash2 size={16} />
          {tr("Удалить")}
        </button>
      </footer>
      {confirm && (
        <Sheet
          title={tr("Удалить выбранные файлы?")}
          close={() => ask(false)}
          actions={
            <>
              <button className="soft" onClick={() => ask(false)}>
                {tr("Отмена")}
              </button>
              <button className="soft danger" onClick={() => run(true)}>
                {tr("Удалить навсегда")}
              </button>
            </>
          }
        >
          <p className="warn">
            {tr(
              "Похожие изображения могут отличаться. Эти файлы будут удалены без корзины.",
            )}
          </p>
          <div className="review">
            {selected.map((i) => (
              <small key={i.id}>{i.path}</small>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

export type Limits = {
  type: string;
  min: string;
  max: string;
  days: string;
  selected: boolean;
};
export const clearLimits: Limits = {
  type: "all",
  min: "",
  max: "",
  days: "",
  selected: false,
};
export function typeOf(file: Item) {
  const ext = file.path.split(".").at(-1)?.toLowerCase() || "";
  if (/^(jpg|jpeg|png|bmp|heic|gif|webp|tif|tiff|raw|avif)$/.test(ext))
    return "image";
  if (/^(wmv|mp4|mov|avi|mkv|webm|m4v)$/.test(ext)) return "video";
  if (/^(mp3|wav|flac|m4a|ogg|aac)$/.test(ext)) return "audio";
  if (/^(zip|rar|gz|7z|tar|bz2|xz)$/.test(ext)) return "archive";
  if (/^(exe|msi|msix|msixbundle|appx)$/.test(ext)) return "installer";
  if (/^(doc|docx|pdf|xls|xlsx|pptx|rtf|txt|odt|md|csv)$/.test(ext))
    return "doc";
  return "other";
}
export function allowedBy(file: Item, l: Limits) {
  return (
    (l.type === "all" || l.type === typeOf(file)) &&
    (!l.min || file.size >= Number(l.min) * 1024 * 1024) &&
    (!l.max || file.size <= Number(l.max) * 1024 * 1024) &&
    (!l.days || Date.now() - file.modified / 1e6 >= Number(l.days) * 86400000)
  );
}
export function FileFilters({
  value,
  onChange,
  tab,
}: {
  value: Limits;
  onChange: (l: Limits) => void;
  tab: string;
}) {
  const [editing, edit] = useState<Limits>();
  const count = Object.entries(value).filter(
    ([k, v]) => v !== clearLimits[k as keyof Limits],
  ).length;
  const options: Record<string, string> = {
    all: tr("Все"),
    image: tr("Изображения"),
    video: tr("Видео"),
    audio: tr("Музыка"),
    archive: tr("Архивы"),
    installer: tr("Установщики"),
    doc: tr("Документы"),
    other: tr("Другие"),
  };
  const valid =
    editing &&
    (!editing.min || !editing.max || +editing.min <= +editing.max) &&
    [editing.min, editing.max, editing.days].every(
      (s) => !s || (/^\d{1,8}$/.test(s) && Number(s) >= 0),
    );
  return (
    <>
      <button
        className={"soft filterButton" + (count ? " on" : "")}
        aria-label={tr("Фильтры файлов")}
        title={tr("Фильтры файлов")}
        onClick={() => edit(value)}
      >
        <SlidersHorizontal size={17} />
        {count || ""}
      </button>
      {editing && (
        <Sheet
          title={tr("Фильтры файлов")}
          close={() => edit(undefined)}
          actions={
            <>
              <button className="link" onClick={() => edit(clearLimits)}>
                {tr("Сбросить")}
              </button>
              <button className="soft" onClick={() => edit(undefined)}>
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                disabled={!valid}
                onClick={() => {
                  onChange(editing);
                  edit(undefined);
                }}
              >
                {tr("Применить")}
              </button>
            </>
          }
        >
          <p>{tr("Тип файла")}</p>
          <div className="tabs filterTypes">
            {Object.entries(options).map(([k, label]) => (
              <button
                key={k}
                className={k === editing.type ? "on" : ""}
                aria-pressed={k === editing.type}
                onClick={() => edit({ ...editing, type: k })}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="limitFields">
            {(["min", "max", "days"] as const).map((k, i) => (
              <label key={k}>
                {[tr("От, МБ"), tr("До, МБ"), tr("Без изменений, дней")][i]}
                <input
                  inputMode="numeric"
                  placeholder={
                    tab === "large" && k === "min"
                      ? "100"
                      : tab === "old" && k === "days"
                        ? "180"
                        : "—"
                  }
                  value={editing[k]}
                  onChange={(e) => edit({ ...editing, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          {!valid && (
            <p className="warn">
              {tr(
                "Укажите целые неотрицательные значения и проверьте границы.",
              )}
            </p>
          )}
          <label>
            <input
              type="checkbox"
              checked={editing.selected}
              onChange={(e) => edit({ ...editing, selected: e.target.checked })}
            />
            {tr("Только выбранные")}
          </label>
        </Sheet>
      )}
    </>
  );
}
export function Keep({
  item,
  keep,
  active,
}: {
  item: Item;
  keep: (i: Item) => void;
  active: boolean;
}) {
  return (
    <button
      className={"plain keepButton" + (active ? " active" : "")}
      aria-pressed={active}
      title={tr("Оставить эту копию")}
      aria-label={tr("Оставить эту копию") + " · " + item.path}
      onClick={() => keep(item)}
    >
      <ShieldCheck size={18} />
    </button>
  );
}
