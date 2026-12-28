import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  MoreHorizontal,
  ShieldPlus,
  Check,
  Undo2,
  ChevronLeft,
  ChevronRight,
  Eye,
  File,
  Images,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "./Glyphs";
import { call, size, sum, type Item, type Outcome } from "./api";
import { fileCount, locale, tr } from "./i18n";
import { useActions, menuKey } from "./Actions";
import { Sheet, Protections } from "./Safety";
import { Select, ScrollBox } from "./Controls";
import { type ClockKey, type Grouping, types, fileDate } from "./fileFacts";
import "./media.css";

type Reference = {
  id: string;
  path: string;
  token?: string;
  attachment?: boolean;
};
type Preview = {
  created?: number;
  accessed?: number;
  taken?: number;
  duration?: number;
  pages?: number;
  audio?: string;
  width?: number;
  height?: number;
  size: number;
  modified: number;
  image?: string;
  text?: string;
  message?: string;
  truncated: boolean;
};
type ImageMatch = {
  sharpness?: number;
  id: string;
  width: number;
  height: number;
};
export type Comparison = {
  attempted?: number;
  remaining?: number;
  formats?: Record<string, number>;
  groups: ImageMatch[][];
  checked: number;
  skipped: number;
  limited: boolean;
};
type View = { group: Reference[]; index: number; properties?: boolean };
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
    properties: (f: Item) => set({ group: [f], index: 0, properties: true }),
    modal: view && <Viewer view={view} close={() => set(undefined)} />,
  };
}
function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function Viewer({ view, close }: { view: View; close: () => void }) {
  const [index, focus] = useState(view.index);
  const [properties, details] = useState(!!view.properties);
  const [mediaError, badAudio] = useState(false);
  const item = view.group[index];
  const [data, setData] = useState<Preview>();
  const [error, warn] = useState("");
  const move = (by: number) => {
    setData(undefined);
    badAudio(false);
    warn("");
    focus((i) => Math.max(0, Math.min(view.group.length - 1, i + by)));
  };
  useEffect(() => {
    let current = true;
    if ("cloud" in item && item.cloud) {
      const file = item as Item;
      const base = {
        ...file,
        truncated: false,
        message: tr("Содержимое облачного файла не загружалось"),
      };
      setData(base);
      if (
        !properties &&
        file.cloud?.status === "local" &&
        typeOf(file) === "image"
      ) {
        void call<string | null>("cloud_preview", { id: item.id })
          .then((image) => {
            if (current && image)
              setData({
                ...base,
                image,
                message: tr("Сохранённая миниатюра Windows"),
              });
          })
          .catch(() => {});
      }
      return () => {
        current = false;
      };
    }
    const timer = setTimeout(
      () =>
        void call<Preview>(
          item.attachment ? "attachment_preview" : "preview_file",
          {
            id: item.id,
            token: item.token ?? null,
            thumb: false,
          },
        )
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
  }, [item, properties]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.target instanceof HTMLMediaElement) return;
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
      title={properties ? tr("Свойства") : tr("Быстрый просмотр")}
      wide
      close={close}
      actions={
        <>
          <button className="link" onClick={() => details(!properties)}>
            {properties ? tr("Быстрый просмотр") : tr("Свойства")}
          </button>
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
        {properties && data ? (
          <div className="propertyList">
            {[
              [
                tr("Тип файла"),
                leaf(item.path).includes(".")
                  ? leaf(item.path).split(".").at(-1)?.toUpperCase()
                  : tr("Нет данных"),
              ],
              [tr("Размер"), size(data.size)],
              [
                tr("Создан"),
                data.created
                  ? new Date(data.created).toLocaleString(locale())
                  : "",
              ],
              [
                tr("Изменено"),
                new Date(data.modified / 1e6).toLocaleString(locale()),
              ],
              [
                tr("Метка доступа Windows"),
                data.accessed
                  ? new Date(data.accessed).toLocaleString(locale())
                  : "",
              ],
              [
                tr("Снято"),
                data.taken ? new Date(data.taken).toLocaleString(locale()) : "",
              ],
              [tr("Длительность"), data.duration ? clock(data.duration) : ""],
              [tr("Страниц"), data.pages ?? ""],
              [
                tr("Разрешение"),
                data.width && data.height
                  ? data.width + " × " + data.height
                  : "",
              ],
            ]
              .filter(([, v]) => v)
              .map(([label, v]) => (
                <div className="line" key={label}>
                  <span className="text">{label}</span>
                  <b>{v}</b>
                </div>
              ))}
            {data.accessed && (
              <small>
                {tr(
                  "Windows может обновлять метку доступа с задержкой или не обновлять совсем. Это не точная дата открытия.",
                )}
              </small>
            )}
          </div>
        ) : (
          <div className="lookContent">
            {error ? (
              <p className="warn">{error}</p>
            ) : !data ? (
              <span>{tr("Загрузка…")}</span>
            ) : data.image ? (
              <img src={data.image} alt={leaf(item.path)} />
            ) : data.audio && !mediaError ? (
              <audio
                src={data.audio}
                controls
                preload="metadata"
                onError={() => badAudio(true)}
              />
            ) : data.text != null ? (
              <pre>{data.text}</pre>
            ) : (
              <>
                <File size={48} />
                <p>
                  {tr(
                    data.message ??
                      "Для этого формата доступны только свойства",
                  )}
                </p>
              </>
            )}
          </div>
        )}
        <div className="lookInfo">
          <b>{leaf(item.path)}</b>
          <small>{item.path}</small>
          {data && !properties && (
            <small>
              {size(data.size)}
              {data.width ? " " + data.width + " × " + data.height : ""}{" "}
              {new Date(data.modified / 1e6).toLocaleString(locale())}
              {data.pages
                ? " " +
                  tr("Первая страница") +
                  " " +
                  tr("из") +
                  " " +
                  data.pages
                : ""}
              {data.duration ? " " + clock(data.duration) : ""}
              {data.truncated ? tr(" Показано начало файла") : ""}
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
      aria-label={tr("Быстрый просмотр") + " " + item.path}
      title={tr("Быстрый просмотр Пробел")}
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
export function Thumbnail({ item }: { item: Item }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [url, set] = useState("");
  useEffect(() => {
    let active = true,
      visible = false;
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (!entry.isIntersecting) {
          set("");
          return;
        }
        queue.push(async () => {
          if (!active || !visible) return;
          try {
            const data = await call<Preview>("preview_file", {
              id: item.id,
              token: null,
              thumb: true,
            });
            if (active && visible) set(data.image ?? "");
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
  report,
  set,
}: {
  report?: Comparison;
  set: (r: Comparison) => void;
  files: Item[];
  progress: [number, string];
  lock: (on: boolean) => void;
  complete: (r: Outcome, items: Item[]) => void;
  notify: (e: unknown) => void;
}) {
  const [busy, working] = useState<"scan" | "remove">();
  const [order, sort] = useState("savings");
  const [pinned, pin] = useState<Record<string, string>>({});
  const commands = useActions();
  const guard = useContext(Protections);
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
  const potential = (g: (typeof groups)[number]) =>
    sum(g.map((m) => m.file)) - g[0].file.size;
  matched.sort((a, b) =>
    order === "count"
      ? b.length - a.length
      : order === "date"
        ? b[0].file.modified - a[0].file.modified
        : potential(b) - potential(a),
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
  function choose(
    g: (typeof groups)[number],
    mode: "best" | "undo" | "newest",
  ) {
    const next = new Set(chosen);
    const keep =
      pinned[g[0].id] ??
      (mode === "newest"
        ? [...g].sort((a, b) => b.file.modified - a.file.modified)[0].id
        : g[0].id);
    for (const m of g) {
      if (!m.file.path.toLowerCase().includes(query.trim().toLowerCase()))
        continue;
      if (m.id === keep || m.file.group || mode === "undo") next.delete(m.id);
      else next.add(m.id);
    }
    select(next);
  }
  async function run(remove = false, morePhotos = false) {
    if (busy) return;
    lock(true);
    working(remove ? "remove" : "scan");
    ask(false);
    try {
      if (remove) {
        const ids = selected.map((f) => f.id);
        if (!ids.length) return;
        const result = await call<Outcome>("apply", {
          action: "photo_delete",
          ids,
        });
        complete(result, selected);
      } else {
        const result = await call<Comparison>("compare_photos", {
          previous: morePhotos ? report?.attempted : 0,
        });
        pin({});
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
              {tr("Проверено файлов ")}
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
        <small>
          {tr("По 8 000 изображений за проход, до 32 МБ и 24 Мп каждое")}
        </small>
      </div>
    );
  return (
    <>
      <div className="tools">
        <b>
          {tr("Групп")} <span className="quantity">{matched.length}</span>
        </b>
        <label className="search">
          <input
            aria-label={tr("Поиск по пути")}
            placeholder={tr("Поиск по пути")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <Select
          label={tr("Сортировка серий")}
          options={{
            savings: tr("По экономии"),
            count: tr("По числу снимков"),
            date: tr("По дате"),
          }}
          value={order}
          change={sort}
        />
        <button className="soft" onClick={() => run(false, !!report.limited)}>
          {report.limited ? tr("Продолжить проверку") : tr("Сравнить снова")}
        </button>
      </div>
      <small>
        <span>
          {tr("Проверено файлов ")}
          {report.checked}
        </span>{" "}
        {report.skipped > 0 && (
          <span className="readout">
            {tr("Пропущено ")}
            {report.skipped}
          </span>
        )}
        {report.limited
          ? tr(" Достигнут лимит") +
            " " +
            tr("Осталось") +
            " " +
            report.remaining
          : ""}
        {Object.entries(report.formats ?? {}).map(([key, n]) => (
          <span className="readout" key={key}>
            {key.toUpperCase()} <span className="quantity">{n}</span>
          </span>
        ))}{" "}
        <span className="readout">
          {tr("Сходство приблизительное. Отметьте только лишние кадры.")}
        </span>
      </small>
      <ScrollBox label={tr("Похожие снимки")}>
        {!matched.length && <div className="empty">{tr("Нет совпадений")}</div>}
        {matched.slice(0, limit).map((g, n) => {
          const list = g.map((m) => m.file);
          const left = g.filter((m) => !chosen.has(m.id)).length;
          const keep = pinned[g[0].id];
          const assigned = selected.filter((f) => g.some((m) => m.id === f.id));
          const setTitle = tr("Серия") + " " + (n + 1);
          const showGroup = (
            e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>,
          ) =>
            commands.show(
              e,
              setTitle,
              size(sum(list)),
              [
                {
                  title: tr("Оставить лучший кадр"),
                  icon: <Check />,
                  run: () => choose(g, "best"),
                },
                {
                  title: tr("Оставить новый кадр"),
                  icon: <Check />,
                  run: () => choose(g, "newest"),
                  disabled: !!keep,
                },
                {
                  title: tr("Снять выбор"),
                  icon: <Undo2 />,
                  run: () => choose(g, "undo"),
                },
                {
                  title: tr("Добавить в исключения"),
                  icon: <ShieldPlus />,
                  run: () =>
                    guard.ask({
                      paths: list.map((f) => f.path),
                      module: "files",
                      label: setTitle,
                    }),
                },
              ],
              <Images />,
            );
          const showFile = (
            e: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>,
            file: Item,
          ) => {
            commands.show(
              e,
              leaf(file.path),
              size(file.size),
              [
                {
                  title: tr("Быстрый просмотр"),
                  icon: <Eye />,
                  run: () => open(file, list),
                },
                {
                  title:
                    keep === file.id
                      ? tr("Снять закрепление")
                      : tr("Оставить этот кадр"),
                  icon: <ShieldCheck />,
                  run: () => {
                    const next = { ...pinned };
                    if (keep === file.id) delete next[g[0].id];
                    else next[g[0].id] = file.id;
                    pin(next);
                    const ids = new Set(chosen);
                    ids.delete(file.id);
                    select(ids);
                  },
                },
                {
                  title: tr("В Проводнике"),
                  icon: <ExternalLink />,
                  run: () =>
                    call("launch", { target: "show", id: file.id }).catch(
                      notify,
                    ),
                },
                {
                  title: tr("Добавить в исключения"),
                  icon: <ShieldPlus />,
                  run: () => guard.ask({ path: file.path, module: "files" }),
                },
              ],
              <Images />,
            );
          };
          return (
            <div key={g[0].id} className="photoGroup">
              <div className="seriesTitle" onContextMenu={showGroup}>
                <span className="text">
                  <b>
                    {matched.length > 1 && <span>{setTitle}</span>}
                    <span
                      className={matched.length > 1 ? "readout" : undefined}
                    >
                      {fileCount(g.length)}
                    </span>
                    <span className="readout">{size(sum(list))}</span>
                  </b>
                  {assigned.length > 0 && matched.length > 1 && (
                    <small>
                      {tr("Выбрано ")}
                      {assigned.length}{" "}
                      <span className="readout">{size(sum(assigned))}</span>
                    </small>
                  )}
                </span>
                <button
                  className="link"
                  onClick={() => choose(g, assigned.length ? "undo" : "best")}
                >
                  {assigned.length ? tr("Снять выбор") : tr("Выбрать лишние")}
                </button>
                <button
                  className="rowMore"
                  aria-label={tr("Действия с серией") + " " + (n + 1)}
                  onClick={showGroup}
                  onKeyDown={(e) => {
                    if (menuKey(e)) showGroup(e);
                  }}
                >
                  <MoreHorizontal size={17} />
                </button>
              </div>
              <div className="photoGrid">
                {g.map((m, i) => {
                  const checked = chosen.has(m.id);
                  const disabled =
                    (!checked &&
                      (left <= 1 || !!m.file.group || keep === m.id)) ||
                    !m.file.path
                      .toLowerCase()
                      .includes(query.trim().toLowerCase());
                  return (
                    <div
                      key={m.id}
                      onContextMenu={(e) => showFile(e, m.file)}
                      onKeyDown={(e) => {
                        if (menuKey(e)) showFile(e, m.file);
                      }}
                      className={"photoTile" + (checked ? " selected" : "")}
                    >
                      <button
                        className="photoOpen"
                        aria-label={tr("Быстрый просмотр") + " " + m.file.path}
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
                            {m.width} × {m.height}{" "}
                            <span className="readout">{size(m.file.size)}</span>
                          </small>
                        </span>
                      </label>
                      <div className="photoVerdict">
                        <small
                          title={tr(
                            "Сравниваем контраст деталей при одном масштабе. При близком результате учитываем разрешение.",
                          )}
                        >
                          {m.file.group
                            ? tr("Точные копии — в «Дубликатах»")
                            : keep === m.id
                              ? tr("Останется по выбору")
                              : i === 0 && !keep
                                ? m.sharpness != null &&
                                  Math.floor(m.sharpness / 12) >
                                    Math.floor((g[1].sharpness ?? 0) / 12)
                                  ? tr("Чётче других")
                                  : m.width * m.height >
                                      g[1].width * g[1].height
                                    ? tr("Наибольшее разрешение")
                                    : tr("Сопоставимое качество")
                                : ""}
                        </small>
                        <button
                          className="rowMore"
                          onClick={(e) => showFile(e, m.file)}
                          aria-label={
                            tr("Действия со снимком") + " " + leaf(m.file.path)
                          }
                        >
                          <MoreHorizontal size={17} />
                        </button>
                      </div>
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
          {selected.length ? (
            <>
              {tr("Выбрано ")}
              {selected.length}{" "}
              <span className="readout">{size(sum(selected))}</span>
            </>
          ) : (
            tr("Ничего не выбрано")
          )}
        </b>
        {chosen.size > 0 &&
          (matched.length > 1 || chosen.size > selected.length) && (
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
      {commands.menu}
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
  clock: ClockKey;
  group: Grouping;
  type: string;
  min: string;
  max: string;
  days: string;
  selected: boolean;
};
export const clearLimits: Limits = {
  clock: "modified",
  group: "folder",
  type: "all",
  min: "",
  max: "",
  days: "",
  selected: false,
};
export function typeOf(file: Item) {
  const ext = file.path.split(".").at(-1)?.toLowerCase() || "";
  if (
    /^(jpg|jpeg|png|bmp|heic|heif|dng|cr2|nef|arw|rw2|gif|webp|tif|tiff|raw|avif)$/.test(
      ext,
    )
  )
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
    (!l.days ||
      Date.now() - (fileDate(file, l.clock) ?? Infinity) >=
        Number(l.days) * 86400000)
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
          <div className="line filterPresentation">
            {tab !== "cloud" && (
              <Select
                label={tr("Группировка")}
                value={editing.group}
                options={{
                  folder: tr("По папке"),
                  volume: tr("Диапазоны размера"),
                  age: tr("По давности"),
                  origin: tr("По источнику"),
                }}
                change={(v) => edit({ ...editing, group: v as Grouping })}
              />
            )}
            <Select
              label={tr("Вид даты")}
              value={editing.clock}
              options={types()}
              change={(v) => edit({ ...editing, clock: v as ClockKey })}
            />
          </div>
          {editing.clock === "accessed" && (
            <p>
              {tr(
                "Метка доступа Windows приблизительна. Файлы без даты не попадут в выборку по давности.",
              )}
            </p>
          )}
          <div className="limitFields">
            {(["min", "max", "days"] as const).map((k, i) => (
              <label key={k}>
                {
                  [
                    tr("От, МБ"),
                    tr("До, МБ"),
                    editing.clock === "modified"
                      ? tr("Без изменений, дней")
                      : tr("Старше, дней"),
                  ][i]
                }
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
      aria-label={tr("Оставить эту копию") + " " + item.path}
      onClick={() => keep(item)}
    >
      <ShieldCheck size={18} />
    </button>
  );
}
