import { pickFolder } from "./Locations";
import { HelpLink } from "./Help";
import { FolderGlyph, DriveGlyph } from "./StorageArt";
import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Gamepad2,
  FolderPlus,
  Search,
  Trash2,
  AlertTriangle,
  Package,
  RefreshCw,
  ShieldCheck,
  X,
} from "./Glyphs";
import { call, size, type Product } from "./api";
import { Sheet } from "./Safety";
import { ScrollBox, Select, ListEnd } from "./Controls";
import { tr, locale } from "./i18n";
import type { Row } from "./lensModel";
import "./storage.css";

export type Source = {
  id: string;
  root: string;
  drive: string;
  name: string;
  folder: boolean;
  removable: boolean;
  system: boolean;
  readonly: boolean;
  total: number;
  free: number;
};
const last = (path: string) =>
  path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
export function SourcePicker({
  value,
  personal = false,
  change,
  compact = false,
}: {
  value?: Source;
  personal?: boolean;
  change: (s?: Source) => void;
  compact?: boolean;
}) {
  const [open, show] = useState(false);
  const [sources, load] = useState<Source[]>();
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const title = tr("Выбрать диск или папку");
  const text = value
    ? value.folder
      ? last(value.root)
      : value.drive.slice(0, 2)
    : personal
      ? tr("Личные папки")
      : tr("Системный диск");
  function list() {
    warn("");
    load(undefined);
    call<Source[]>("storage_sources")
      .then(load)
      .catch((e) => {
        warn(String(e));
        load([]);
      });
  }
  function choose(s?: Source) {
    show(false);
    change(s);
  }
  async function browse() {
    lock(true);
    warn("");
    try {
      const source = await pickFolder();
      if (source) choose(source);
    } catch (e) {
      warn(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <button
        className={compact ? "hint sourceChoice" : "soft sourceChoice"}
        title={value?.root ?? title}
        aria-label={title}
        onClick={() => {
          show(true);
          list();
        }}
      >
        {value?.folder || (personal && !value) ? (
          <FolderGlyph open size={16} />
        ) : (
          <DriveGlyph size={18} removable={value?.removable} />
        )}{" "}
        <span>{text}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <Sheet
          title={title}
          close={() => show(false)}
          busy={busy}
          wide
          actions={
            <>
              <button
                className="plain"
                disabled={busy}
                aria-label={tr("Обновить список")}
                onClick={list}
              >
                <RefreshCw size={17} />
              </button>
              <button
                className="soft"
                disabled={busy}
                onClick={() => show(false)}
              >
                {tr("Отмена")}
              </button>
              <button className="soft accent" disabled={busy} onClick={browse}>
                <FolderGlyph open size={16} />
                {tr("Выбрать папку")}
              </button>
            </>
          }
        >
          {personal && (
            <button
              className="line drivePick"
              aria-pressed={!value}
              disabled={busy}
              onClick={() => choose()}
            >
              <FolderGlyph open size={35} />
              <span className="text">
                <b>{tr("Личные папки")}</b>
                <small>
                  {tr(
                    "Загрузки, документы, рабочий стол, музыка, видео и изображения",
                  )}
                </small>
              </span>
              {!value && <Check size={18} />}
            </button>
          )}
          {!sources && <p>{tr("Получаем сведения…")}</p>}
          {sources?.map((s) => (
            <button
              key={s.id}
              className="line drivePick"
              aria-pressed={value?.id === s.id}
              disabled={busy}
              onClick={() => choose(s)}
            >
              <DriveGlyph size={35} removable={s.removable} />
              <span className="text">
                <b>
                  {s.drive} {s.name || (s.system ? "Windows" : tr("Диск"))}
                </b>
                <small>
                  {size(s.free) + tr(" свободно из ") + size(s.total)}
                  {s.readonly ? " " + tr("Только чтение") : ""}
                </small>
                <span className="bar">
                  <i
                    style={{
                      width:
                        Math.min(100, 100 - (100 * s.free) / (s.total || 1)) +
                        "%",
                    }}
                  />
                </span>
              </span>
              {value?.id === s.id ? (
                <Check size={18} />
              ) : (
                <ChevronRight size={17} />
              )}
            </button>
          ))}
          {value?.folder && (
            <button
              className="line drivePick"
              aria-pressed="true"
              onClick={() => choose(value)}
            >
              <FolderGlyph open size={35} />
              <span className="text">
                <b>{value.root}</b>
              </span>
              <Check size={18} />
            </button>
          )}
          {error && <p className="warn">{error}</p>}
          <p>
            {personal
              ? tr(
                  "Полная проверка файлов в выбранной области включает поиск точных копий. Системные пути защищены.",
                )
              : tr(
                  "Карта покажет доступные папки выбранного диска. Сетевые пути и ссылки пропускаются.",
                )}
          </p>
        </Sheet>
      )}
    </>
  );
}

type Hit = { item: Row; path: string; parent: number };
export function DiskSearch({
  token,
  jump,
}: {
  token: string;
  jump: (row: Row, parent: number) => void;
}) {
  const [open, show] = useState(false);
  const [query, search] = useState("");
  const [offset, setOffset] = useState(0);
  const [matches, setMatches] = useState<{ total: number; rows: Hit[] }>();
  const [error, warn] = useState("");
  useEffect(() => {
    if (!open || !query.trim()) return;
    let current = true;
    const timer = setTimeout(
      () => {
        call<{ total: number; rows: Hit[] }>("disk_search", {
          token,
          query,
          offset,
        })
          .then((r) => {
            if (!current) return;
            setMatches((previous) => ({
              total: r.rows.length ? r.total : offset,
              rows: offset && previous ? [...previous.rows, ...r.rows] : r.rows,
            }));
          })
          .catch((e) => {
            if (current) warn(String(e));
          });
      },
      offset ? 0 : 200,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [open, query, offset, token]);
  const title = tr("Поиск по всей карте");
  function resetResults() {
    setOffset(0);
    setMatches(undefined);
    warn("");
  }
  return (
    <>
      <button
        className="plain"
        title={title}
        aria-label={title}
        onClick={() => {
          show(true);
          resetResults();
        }}
      >
        <Search size={17} />
      </button>
      {open && (
        <Sheet
          title={title}
          close={() => show(false)}
          wide
          actions={
            <button className="soft" onClick={() => show(false)}>
              {tr("Закрыть")}
            </button>
          }
        >
          <input
            autoFocus
            className="pathInput"
            aria-label={title}
            placeholder={tr("Имя файла или папки")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              resetResults();
            }}
          />
          {query.trim() &&
            (!matches ? (
              !error && <p>{tr("Поиск…")}</p>
            ) : (
              <>
                <p>
                  {matches.total
                    ? tr("Объектов ") + matches.total.toLocaleString(locale())
                    : tr("Нет совпадений")}
                </p>
                {matches.rows.map((h) => (
                  <button
                    className="line drivePick"
                    key={h.item.id}
                    onClick={() => {
                      show(false);
                      jump(h.item, h.parent);
                    }}
                  >
                    <FolderGlyph open size={17} />
                    <span className="text">
                      <b>{h.item.name}</b>
                      <small>{h.path}</small>
                    </span>
                    <b>{size(h.item.bytes)}</b>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!error &&
                  matches.rows.length < matches.total &&
                  (matches.rows.length === offset ? (
                    <small role="status">{tr("Поиск…")}</small>
                  ) : (
                    <ListEnd
                      cursor={matches.rows.length}
                      load={() => setOffset(matches.rows.length)}
                    />
                  ))}
              </>
            ))}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}

export type Software = {
  block?: string;
  issue?: string;
  estimate?: number;
  launchable?: boolean;
  vendor?: string | null;
  name: string;
  source: string;
  path: string;
  version: string;
  publisher: string;
  native_id: string;
  state: string;
  product: string | null;
};
export type Catalog = {
  apps: Software[];
  issues: string[];
  offline: string[];
  drives: string[];
  libraries: { id: string; root: string }[];
};
export function Libraries({
  apps,
  review,
}: {
  apps: Product[];
  review: (a: Product) => void;
}) {
  const [data, setData] = useState<Catalog>();
  const [query, search] = useState("");
  const [source, filter] = useState("all");
  const [picked, inspect] = useState<Software>();
  const [remove, forget] = useState<{ id: string; root: string }>();
  const [busy, setBusy] = useState(true);
  const [error, warn] = useState("");
  const [limit, more] = useState(80);
  const [manage, settings] = useState(false);
  async function reload(action?: "add" | "remove") {
    setBusy(true);
    warn("");
    try {
      const dir = action === "add" ? await pickFolder() : null;
      if (action === "add" && !dir) return;
      const result = await call<Catalog>(
        action ? "library_change" : "app_catalog",
        { add: dir?.id ?? null, remove: remove?.id ?? null },
      );
      setData(result);
      forget(undefined);
      more(80);
      if (action) {
        filter("all");
        search("");
      }
    } catch (e) {
      warn(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void reload();
  }, []);
  const groupNames = [...new Set(data?.apps.map((a) => a.source))].sort();
  const game = (a: Software) =>
    ["Steam", "Epic Games", "Xbox", "Battle.net", "EA", "Ubisoft"].includes(
      a.source,
    );
  const filtered = (data?.apps ?? []).filter(
    (a) =>
      (source === "all" ||
        (source === "games" && game(a)) ||
        source === a.source) &&
      [a.name, a.path, a.publisher, a.native_id]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const status: Record<string, string> = {
    folder: tr("Найдены файлы программы"),
    manifest: tr("Манифест магазина"),
    package: tr("Пакет текущего пользователя"),
    registered: tr("Запись установки Windows"),
  };
  const product = picked && apps.find((a) => a.id === picked.product);
  const title = tr("Источники приложений");
  return (
    <>
      <div className="tools sourceTools">
        <Select
          label={tr("Источник")}
          value={source}
          options={{
            all: tr("Все источники"),
            games: tr("Игры"),
            ...Object.fromEntries(groupNames.map((k) => [k, k])),
          }}
          change={(v) => {
            filter(v);
            more(80);
          }}
        />
        <label className="search">
          <Search size={16} />
          <input
            aria-label={tr("Программа или путь")}
            placeholder={tr("Программа или путь")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              more(80);
            }}
          />
          {query && (
            <button
              onClick={() => search("")}
              aria-label={tr("Очистить поиск")}
            >
              <X size={15} />
            </button>
          )}
        </label>
        <button className="soft" disabled={busy} onClick={() => settings(true)}>
          <FolderPlus size={16} />
          {tr("Мои библиотеки")}{" "}
          <span className="quantity">{data?.libraries.length ?? 0}</span>
        </button>
        <button
          className="plain"
          aria-label={tr("Обновить список")}
          onClick={() => reload()}
          disabled={busy}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {error && !manage && <small className="warn">{error}</small>}
      {data && (
        <div className="librarySummary">
          <small>
            {tr("Объектов ")}
            {filtered.length.toLocaleString(locale())} {tr("Дисков")}{" "}
            {data.drives.length}
          </small>
          {data.issues.length > 0 && (
            <button className="link" onClick={() => settings(true)}>
              <AlertTriangle size={15} />
              {tr("Ограничения")}{" "}
              <span className="quantity">{data.issues.length}</span>
            </button>
          )}
        </div>
      )}
      <ScrollBox label={title} key={query + source}>
        {busy ? (
          <div className="empty" role="status">
            <RefreshCw className="spin" />
            {tr("Проверяем библиотеки и пакеты Windows…")}
          </div>
        ) : error && !data ? (
          <div className="empty">
            <HelpLink />
          </div>
        ) : !filtered.length ? (
          <div className="empty">{tr("Нет совпадений")}</div>
        ) : (
          filtered.slice(0, limit).map((a, i) => (
            <button
              key={i}
              className="line drivePick"
              onClick={() => inspect(a)}
            >
              {game(a) ? <Gamepad2 size={21} /> : <Package size={20} />}
              <span className="text">
                <b>{a.name}</b>
                <small title={a.path || a.publisher}>
                  {a.path || a.publisher || status[a.state]}
                </small>
              </span>
              <small>{a.source}</small>
              <ChevronRight size={16} />
            </button>
          ))
        )}
        {!busy && filtered.length > limit && (
          <ListEnd cursor={limit} load={() => more(limit + 80)} />
        )}
      </ScrollBox>
      <small>
        {tr(
          "Источники помогают отличить установленную игру от остатков. Путь или манифест сами по себе не разрешают удаление.",
        )}
      </small>
      {picked && (
        <Sheet
          title={picked.name}
          close={() => inspect(undefined)}
          actions={
            <>
              <button className="soft" onClick={() => inspect(undefined)}>
                {tr("Готово")}
              </button>
              {product && (
                <button
                  className="soft accent"
                  onClick={() => {
                    inspect(undefined);
                    review(product);
                  }}
                >
                  {tr("Связанные данные")}
                </button>
              )}
            </>
          }
        >
          <p>
            {picked.source} {status[picked.state]}
          </p>
          {picked.path && <div className="pathText">{picked.path}</div>}
          <p>
            {[picked.publisher, picked.version, picked.native_id]
              .filter(Boolean)
              .join(" ")}
          </p>
          {!product && (
            <small>
              {tr(
                "Только просмотр. Управляйте установкой через исходный магазин или программу.",
              )}
            </small>
          )}
        </Sheet>
      )}
      {manage && (
        <Sheet
          title={tr("Мои библиотеки")}
          wide
          close={() => {
            if (!busy) {
              settings(false);
              forget(undefined);
            }
          }}
          busy={busy}
          actions={
            <>
              <button
                className="soft"
                disabled={busy}
                onClick={() => (remove ? forget(undefined) : settings(false))}
              >
                {remove ? tr("Отмена") : tr("Готово")}
              </button>
              <button
                className={"soft " + (remove ? "danger" : "accent")}
                disabled={busy}
                onClick={() => reload(remove ? "remove" : "add")}
              >
                {remove ? tr("Забыть путь") : tr("Выбрать папку")}
              </button>
            </>
          }
        >
          {remove ? (
            <>
              <div className="pathText">{remove.root}</div>
              <p>
                {tr("Уберём только путь из списка. Файлы останутся на месте.")}
              </p>
            </>
          ) : (
            <>
              <p>
                {tr(
                  "Добавьте каталог с переносимыми программами или библиотеку Steam. Путь запоминается на этом компьютере. Подключайте накопитель перед поиском остатков.",
                )}
              </p>
              {data?.libraries.map((l) => (
                <div key={l.id} className="line">
                  <ShieldCheck size={18} />
                  <span className="text">
                    <b>{l.root}</b>
                    <small>
                      {data.offline.includes(l.root)
                        ? tr("Недоступно")
                        : tr("Подключено")}
                    </small>
                  </span>
                  <button
                    aria-label={tr("Забыть путь") + " " + l.root}
                    className="plain"
                    onClick={() => forget(l)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              {data?.issues.map((i) => (
                <p className="warn" key={i}>
                  {tr(i)}
                </p>
              ))}
              {data?.offline.map((v) => (
                <div className="pathText" key={v}>
                  {v}
                </div>
              ))}
            </>
          )}
          {error && <p className="warn">{error}</p>}
        </Sheet>
      )}
    </>
  );
}

export function FreeChange({
  before,
  after,
}: {
  before?: number | null;
  after?: number | null;
}) {
  if (before == null || after == null) return null;
  return (
    <small>
      {tr("Свободно до и после")} {size(before)} → {size(after)}
    </small>
  );
}

export function StorageOverview({
  close,
  open,
}: {
  close: () => void;
  open: (id: string, source?: Source) => void;
}) {
  const [disks, set] = useState<Source[]>();
  const [error, warn] = useState("");
  useEffect(() => {
    call<Source[]>("storage_sources").then(
      (s) => set(s.filter((v) => !v.folder)),
      (e) => warn(String(e)),
    );
  }, []);
  const options = [
    ["clean", tr("Временные файлы, журналы и кэш")],
    ["assets", tr("Миниатюры Windows")],
    ["bins", tr("Корзина Windows")],
  ];
  return (
    <Sheet title={tr("Память устройства")} close={close} wide>
      <div className="storageOverview">
        {error ? (
          <p className="warn">{error}</p>
        ) : !disks ? (
          <p>{tr("Получаем сведения…")}</p>
        ) : !disks.length ? (
          <p>{tr("Нет данных")}</p>
        ) : (
          disks.map((s) => (
            <button
              key={s.id}
              className="line drivePick"
              onClick={() => open("space", s)}
            >
              <DriveGlyph size={35} removable={s.removable} />
              <span className="text">
                <b>
                  {s.drive} {s.name || (s.system ? "Windows" : tr("Диск"))}
                </b>
                <small>
                  {size(s.free) + tr(" свободно из ") + size(s.total)}
                </small>
                {s.total > 0 && (
                  <span className="bar">
                    <i
                      style={{
                        width:
                          Math.max(
                            0,
                            Math.min(100, 100 - (100 * s.free) / s.total),
                          ) + "%",
                      }}
                    />
                  </span>
                )}
              </span>
              <span>{tr("Анализ диска")}</span>
              <ChevronRight size={16} />
            </button>
          ))
        )}
        <h3>{tr("Очистка")}</h3>
        {options.map(([id, text]) => (
          <button
            key={id}
            className="line storageShortcut"
            onClick={() => open(id)}
          >
            <span className="text">
              <b>{text}</b>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>{" "}
    </Sheet>
  );
}
