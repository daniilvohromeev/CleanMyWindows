import { useLayoutEffect, useRef, useState } from "react";
import { call, date, size } from "./api";
import { tr } from "./i18n";
import { ScrollBox } from "./Controls";
import { Sheet } from "./Safety";
import { DriveGlyph, FolderGlyph } from "./StorageArt";
import { fileGlyph } from "./fileGlyph";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ClipboardCopy,
  Search,
  X,
} from "./Glyphs";
import type { Source } from "./Storage";
import type { CloudAccount } from "./CloudSources";
import "./locations.css";

type View =
  | { kind: "file" | "startup" | "studio" | "cloud"; id: string }
  | { kind: "disk"; token: string; id: number }
  | { kind: "resource" | "background"; index: number }
  | { kind: "app"; id: string; version: string }
  | { kind: "asset"; group: string; id: string }
  | { kind: "extension" };
type Picker = "folderPicker" | "reportPicker" | "cloudPicker" | "clientPicker";
type Target = View | { kind: Picker };
type Row = {
  name: string;
  folder: boolean;
  drive: boolean;
  path: string;
  bytes: number;
  time?: number;
  focus: boolean;
};
type Page = {
  token: string;
  path?: string;
  back: boolean;
  rows: Row[];
  selectable: boolean;
  limited: boolean;
  skipped: number;
};
type Pick = { token: string; id?: number };
type Ticket = { target: Target; resolve: (pick: Pick | null) => void };
let present: ((ticket: Ticket) => void) | undefined;
function request(target: Target) {
  return new Promise<Pick | null>((resolve) => {
    if (present) present({ target, resolve });
    else resolve(null);
  });
}
export async function showLocation(target: View) {
  await request(target);
}
export async function pickFolder() {
  const choice = await request({ kind: "folderPicker" });
  return choice ? call<Source>("pick_folder", choice) : null;
}
export async function pickCloud(mode: string) {
  const choice = await request({ kind: "cloudPicker" });
  return choice ? call<CloudAccount>("cloud_pick", { ...choice, mode }) : null;
}
export async function pickReport() {
  return request({ kind: "reportPicker" });
}
export async function pickClient() {
  return request({ kind: "clientPicker" });
}

// Mounted once above the main workspace so opening a folder never replaces
// a review sheet or drops its selection, scroll position or focus.
export function Locations() {
  const [active, set] = useState<Ticket>();
  const current = useRef<Ticket | undefined>(undefined);
  useLayoutEffect(() => {
    present = (ticket) => {
      if (current.current) ticket.resolve(null);
      else {
        current.current = ticket;
        set(ticket);
      }
    };
    return () => {
      present = undefined;
      current.current?.resolve(null);
      current.current = undefined;
    };
  }, []);
  if (!active) return null;
  return (
    <LocationReview
      target={active.target}
      finish={(value) => {
        current.current = undefined;
        set(undefined);
        active.resolve(value);
      }}
    />
  );
}
function LocationReview({
  target,
  finish,
}: {
  target: Target;
  finish: (p: Pick | null) => void;
}) {
  const [page, set] = useState<Page>();
  const [filter, search] = useState("");
  const [limit, more] = useState(90);
  const [selected, select] = useState<number>();
  const [loading, wait] = useState(true);
  const [error, warn] = useState("");
  const [copied, mark] = useState("");
  const alive = useRef(false);
  const container = useRef<HTMLDivElement>(null);
  const back = useRef<{ filter: string; top: number; limit: number }[]>([]);
  const restore = useRef(0);
  const client = target.kind === "clientPicker";
  const picking = client || target.kind.endsWith("Picker");
  const title =
    target.kind === "reportPicker"
      ? tr("Папка для отчёта")
      : client
        ? tr("Конфигурация Google")
        : picking
          ? tr("Выбрать папку")
          : tr("Содержимое папки");
  const visible = (page?.rows ?? [])
    .map((r, id) => ({ r, id }))
    .filter(({ r }) =>
      r.name.toLowerCase().includes(filter.trim().toLowerCase()),
    );
  const chosen =
    selected !== undefined && visible.some((v) => v.id === selected)
      ? page?.rows[selected]
      : undefined;
  const path = chosen?.path ?? page?.path;
  const release = (token: string) =>
    void call("location_close", { token }).catch(() => {});
  function close() {
    if (page) release(page.token);
    finish(null);
  }
  async function move(id?: number) {
    if (page && loading) return;
    wait(true);
    warn("");
    mark("");
    try {
      const next = page
        ? await call<Page>("location_step", { token: page.token, id })
        : await call<Page>("location_open", { target });
      if (!alive.current) {
        release(next.token);
        return;
      }
      if (page && id !== undefined)
        back.current.push({
          filter,
          limit,
          top: container.current?.querySelector(".scroll")?.scrollTop ?? 0,
        });
      const previous =
        page && id === undefined ? back.current.pop() : undefined;
      restore.current = previous?.top ?? 0;
      search(previous?.filter ?? "");
      more(previous?.limit ?? 90);
      set(next);
      const focus = next.rows.findIndex((r) => r.focus);
      select(focus >= 0 ? focus : undefined);
    } catch (e) {
      if (alive.current) warn(String(e));
    } finally {
      if (alive.current) wait(false);
    }
  }
  const began = useRef(false);
  useLayoutEffect(() => {
    alive.current = true;
    if (!began.current) {
      began.current = true;
      void move();
    }
    return () => {
      alive.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    const pane = container.current?.querySelector<HTMLElement>(".scroll");
    if (pane) {
      pane.scrollTop = restore.current;
      restore.current = 0;
    }
  }, [page]);
  async function copy() {
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      mark(path);
    } catch {
      warn(tr("Не удалось скопировать путь"));
    }
  }
  return (
    <Sheet
      title={title}
      wide
      close={close}
      actions={
        <>
          {!!path && (
            <button className="soft" onClick={copy} disabled={loading}>
              <ClipboardCopy size={16} />
              {copied === path ? tr("Скопировано") : tr("Копировать путь")}
            </button>
          )}
          <button className="soft" onClick={close}>
            {picking ? tr("Отмена") : tr("Готово")}
          </button>
          {picking && (
            <button
              className="soft accent"
              disabled={
                loading || !page || (client ? !chosen : !page?.selectable)
              }
              onClick={() =>
                page &&
                finish(
                  client
                    ? { token: page.token, id: selected }
                    : { token: page.token },
                )
              }
            >
              {client
                ? tr("Использовать файл")
                : target.kind === "reportPicker"
                  ? tr("Сохранить")
                  : tr("Выбрать эту папку")}
            </button>
          )}
        </>
      }
    >
      <div className="locationView" ref={container}>
        <div className="locationBar">
          {page?.back && (
            <button
              className="soft iconKey"
              aria-label={tr("На уровень выше")}
              disabled={loading}
              onClick={() => void move()}
            >
              <ArrowLeft size={17} />
            </button>
          )}
          <span className="locationPath selectable" title={path}>
            {path || tr("Папки и диски")}
          </span>
          <label className="search">
            <Search size={16} />
            <input
              aria-label={tr("Поиск в папке")}
              placeholder={tr("Поиск")}
              value={filter}
              onChange={(e) => {
                search(e.target.value);
                more(90);
                select(undefined);
              }}
            />
            {!!filter && (
              <button
                className="plain"
                aria-label={tr("Очистить поиск")}
                onClick={() => search("")}
              >
                <X size={15} />
              </button>
            )}
          </label>
        </div>
        {error && (
          <small role="alert" className="warn">
            {error}
          </small>
        )}
        <ScrollBox key={page?.token} label={tr("Содержимое папки")}>
          {loading && !page ? (
            <div className="empty" role="status">
              {tr("Получаем сведения…")}
            </div>
          ) : !visible.length && !error ? (
            <div className="empty">
              {filter ? tr("Совпадений нет") : tr("Нет записей")}
            </div>
          ) : (
            visible.slice(0, limit).map(({ r, id }) => {
              const File = fileGlyph(r.name);
              return (
                <button
                  key={id}
                  type="button"
                  className="line locationEntry"
                  title={r.path}
                  aria-pressed={r.folder ? undefined : chosen === r}
                  disabled={loading}
                  onClick={() => {
                    if (r.folder) void move(id);
                    else select(id);
                  }}
                >
                  {r.drive ? (
                    <DriveGlyph size={27} />
                  ) : r.folder ? (
                    <FolderGlyph size={23} />
                  ) : (
                    <File size={22} />
                  )}
                  <span className="text">
                    <b>{r.name}</b>
                    {!page?.path && r.name !== r.path && (
                      <small>{r.path}</small>
                    )}
                  </span>
                  {!!r.time && <small>{date(r.time)}</small>}
                  {!r.folder && <b>{size(r.bytes)}</b>}
                  <span className="locationState">
                    {r.folder ? (
                      <ChevronRight size={16} />
                    ) : chosen === r ? (
                      <Check size={16} />
                    ) : null}
                  </span>
                </button>
              );
            })
          )}
          {visible.length > limit && (
            <button className="soft" onClick={() => more(limit + 90)}>
              {tr("Показать ещё")}
            </button>
          )}
        </ScrollBox>
        {page?.limited && (
          <small>{tr("Показаны первые 20 000 объектов.")}</small>
        )}
        {!!page?.skipped && (
          <small>
            {tr("Пропущено ")}
            {page.skipped}
          </small>
        )}
      </div>
    </Sheet>
  );
}
