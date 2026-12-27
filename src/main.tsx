import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Sparkles,
  BrushCleaning,
  LockKeyhole,
  Gauge,
  Blocks,
  FolderOpen,
  ChartPie,
  ArchiveRestore,
  Settings,
  HardDrive,
  Minus,
  Square,
  X,
  History,
  ChevronRight,
  RefreshCw,
  Search,
  Folder,
  Trash2,
  ArrowLeft,
  Check,
  ArrowUpRight,
  Copy,
  File,
  FileVideo,
  Clock3,
  Monitor,
  Layers,
  Boxes,
  Cpu,
  MemoryStick,
  Download,
  FileText,
  CircleHelp,
  ScanSearch,
  ShieldCheck,
  Wind,
  Wrench,
  Star,
  type LucideIcon,
} from "lucide-react";
import {
  call,
  category,
  date,
  kinds,
  preview,
  size,
  sum,
  type Info,
  type Item,
  type Report,
  type Outcome,
} from "./api";
import { MonitorArt, Gem, paint, RailIcon } from "./Scene";
import { useTheme, themes } from "./theme";
import "./style.css";

const pages: Record<string, [string, LucideIcon, string]> = {
  smart: ["Умная проверка", Sparkles, "#4ba7ff"],
  clean: ["Очистка", BrushCleaning, "#2fd5ed"],
  privacy: ["Приватность", LockKeyhole, "#a97bff"],
  speed: ["Быстродействие", Gauge, "#fb8759"],
  apps: ["Приложения", Blocks, "#f46caa"],
  files: ["Мои файлы", FolderOpen, "#f8b937"],
  space: ["Анализ диска", ChartPie, "#48d7ae"],
  tools: ["Мои инструменты", Wrench, "#879cfc"],
  vault: ["Хранилище", ArchiveRestore, "#91a7ca"],
  settings: ["Настройки", Settings, "#91a7ca"],
  history: ["История", History, "#91a7ca"],
};
const colors = [
  "#68b6ff",
  "#a88aff",
  "#5cddc7",
  "#ffab79",
  "#ff89b9",
  "#ffd86b",
];
const names: Record<string, string> = {
  ...kinds,
  all: "Все файлы",
  duplicates: "Дубликаты",
  large: "Большие",
  old: "Давние",
  ...Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, v[0]])),
};
const msg: Record<string, string> = {
  stage: "В хранилище",
  purge: "Удалить навсегда",
  restore: "Восстановить",
};
const filename = (i: Item) => i.path.split(/[\\/]/).pop();
const now = () => Date.now();
function read<T>(key: string, init: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null") ?? init;
  } catch {
    return init;
  }
}
function save(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
}
function Icon({ name }: { name: string }) {
  const I = pages[name][1];
  return (
    <span className={"badge badge-" + name}>
      {name === "settings" ? <I size={19} /> : <RailIcon name={name} />}
    </span>
  );
}
const details: Record<string, [string, [LucideIcon, string][]]> = {
  smart: [
    "Всё для быстрой работы Windows.",
    [
      [ScanSearch, "Поиск лишних файлов"],
      [Settings, "Проверка системы"],
      [Copy, "Поиск дубликатов"],
    ],
  ],
  clean: [
    "Освободите место на диске.",
    [
      [File, "Временные файлы"],
      [FileText, "Отчёты о сбоях"],
      [Layers, "Кэш DirectX"],
    ],
  ],
  privacy: [
    "Проверьте кэш браузеров. Пароли, история и cookies останутся на месте.",
    [
      [LockKeyhole, "Chrome и Brave"],
      [Monitor, "Microsoft Edge"],
      [Wind, "Firefox"],
    ],
  ],
  files: [
    "Разберите файлы в личных папках.",
    [
      [Copy, "Точные дубликаты"],
      [HardDrive, "Файлы от 100 МБ"],
      [Clock3, "Без изменений более 180 дней"],
    ],
  ],
  space: [
    "Посмотрите, какие папки занимают больше всего места.",
    [
      [Download, "Загрузки и рабочий стол"],
      [FolderOpen, "Документы и изображения"],
      [FileVideo, "Музыка и видео"],
    ],
  ],
};
function Count({ value, motion }: { value: string; motion: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!motion || !ref.current || !/^\d+$/.test(value)) return;
    const element = ref.current,
      begin = performance.now();
    let frame = 0;
    function tick(time: number) {
      const t = Math.max(0, Math.min(1, (time - begin) / 480));
      element.textContent = String(
        Math.round(Number(value) * (1 - (1 - t) ** 3)),
      );
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    tick(begin);
    return () => cancelAnimationFrame(frame);
  }, [value, motion]);
  return <span ref={ref}>{value}</span>;
}
function App() {
  const theme = useTheme();
  const [favs, setFavs] = useState<string[]>(() =>
    read("favorites", ["dns", "startup", "recycle"]),
  );
  const [page, setPage] = useState("smart"),
    [report, setReport] = useState<Report>(),
    [scope, setScope] = useState(""),
    [home, setHome] = useState(true);
  const [sys, setSys] = useState<Info>(),
    [refresh, setRefresh] = useState(false),
    [scanning, setScanning] = useState(false),
    [busy, setBusy] = useState(false);
  const [overview, setOverview] = useState(false);
  const [progress, setProgress] = useState<[number, string]>([0, "temp"]),
    [vault, setVault] = useState<Item[]>([]);
  const [selected, select] = useState(new Set<string>()),
    [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [limit, setLimit] = useState(100);
  const [sort, setSort] = useState("size"),
    [dialog, confirm] = useState(""),
    [toast, setToast] = useState("");
  const [days, setDays] = useState(() => read("days", 7)),
    [motion, setMotion] = useState(() =>
      read("motion", !matchMedia("(prefers-reduced-motion: reduce)").matches),
    );
  const [log, setLog] = useState(() =>
    read<{ t: number; title: string; detail: string }[]>("history", []),
  );
  const last = log.find((e) => e.title === names.smart);
  const modal = useRef<HTMLDialogElement>(null);
  const notify = (x: unknown) => setToast(String(x));
  function record(title: string, detail: string) {
    setLog((prev) => {
      const entries = [{ t: now(), title, detail }, ...prev].slice(0, 100);
      save("history", entries);
      return entries;
    });
  }
  async function info() {
    setRefresh(true);
    try {
      setSys(await call<Info>("system_info"));
    } catch (e) {
      notify(e);
    } finally {
      setRefresh(false);
    }
  }
  async function loadVault() {
    try {
      setVault(await call<Item[]>("stored"));
    } catch (e) {
      notify(e);
    }
  }
  useEffect(() => {
    info();
    loadVault();
    if (preview) {
      const sample = (e: Event) => setProgress((e as CustomEvent).detail);
      window.addEventListener("sample", sample);
      return () => window.removeEventListener("sample", sample);
    }
    const un = listen<[number, string]>("progress", (e) =>
      setProgress(e.payload),
    );
    return () => {
      un.then((fn) => fn());
    };
  }, []);
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => setToast(""), 5200);
      return () => clearTimeout(id);
    }
  }, [toast]);
  useEffect(() => {
    if (dialog) modal.current?.showModal();
    else modal.current?.close();
  }, [dialog]);
  function reset() {
    select(new Set());
    setQuery("");
    setFilter("all");
    setLimit(100);
    setSort("size");
  }
  function go(k: string) {
    if (scanning || busy) return;
    setToast("");
    reset();
    setPage(k);
    setHome(k === "smart");
    setOverview(false);
    if (k === "vault") loadVault();
    if (["apps", "speed"].includes(k)) info();
  }
  async function scan() {
    reset();
    setScanning(true);
    setProgress([0, ""]);
    setToast("");
    if (page === "smart") info();
    try {
      const result = await call<Report>("analyze", { days, scope: page });
      setOverview(page === "smart");
      setReport(result);
      setScope(page === "space" ? "files" : page);
      setHome(false);
      record(
        names[page],
        result.checked.toLocaleString("ru") + " файлов проверено",
      );
    } catch (e) {
      notify(e);
    } finally {
      setScanning(false);
    }
  }
  async function launch(target: string, id?: string) {
    try {
      await call("launch", { target, id });
      if (target === "dns") {
        record("Сеть", "Кэш DNS очищен");
        notify("Кэш DNS очищен");
      }
    } catch (e) {
      notify(e);
    }
  }
  const all = report?.files || [];
  const tech = all.filter((i) => category(i) !== "files");
  const personal = all.filter((i) => category(i) === "files");
  const inVault = page === "vault";
  const items = inVault
    ? vault
    : page === "space"
      ? personal
      : page === "smart"
        ? all.filter(
            (i) =>
              category(i) !== "files" || i.group || i.size >= 100 * 1024 ** 2,
          )
        : all.filter((i) => category(i) === page);
  const known =
    inVault ||
    (!!report &&
      (scope === "smart" || scope === (page === "space" ? "files" : page)));
  const old = (i: Item) => now() - i.modified / 1e6 > 180 * 86400000;
  const matches = (i: Item, k: string) =>
    k === "all" ||
    i.kind === k ||
    category(i) === k ||
    (k === "duplicates" && i.group) ||
    (k === "large" && i.size >= 100 * 1024 ** 2) ||
    (k === "old" && old(i));
  const tabs =
    page === "files"
      ? ["all", "duplicates", "large", "old", "downloads"]
      : page === "smart"
        ? ["all", "clean", "privacy", "duplicates", "large"]
        : ["all", ...new Set(items.map((i) => i.kind))];
  const visible = items.filter(
    (i) =>
      matches(i, filter) && i.path.toLowerCase().includes(query.toLowerCase()),
  );
  if (filter === "duplicates") visible.sort((a, b) => a.group! - b.group!);
  else if (sort === "name")
    visible.sort((a, b) => a.path.localeCompare(b.path));
  else if (sort === "date") visible.sort((a, b) => a.modified - b.modified);
  else if (!inVault) visible.sort((a, b) => b.size - a.size);
  const picked = items.filter((i) => selected.has(i.id));
  const bulk =
    page === "smart" && filter === "all"
      ? visible.filter((i) => category(i) !== "files")
      : visible;
  const allMarked = bulk.length > 0 && bulk.every((i) => selected.has(i.id));
  function mark(files: Item[], value: boolean) {
    const next = new Set(selected);
    for (const i of files) {
      if (value) next.add(i.id);
      else next.delete(i.id);
    }
    select(next);
  }
  async function apply() {
    const action = dialog;
    confirm("");
    setBusy(true);
    try {
      const result = await call<Outcome>("apply", {
        ids: [...selected],
        action,
      });
      const done = new Set(result.success);
      const detail =
        done.size +
        " из " +
        selected.size +
        " · " +
        size(sum(picked.filter((i) => done.has(i.id))));
      record(msg[action], detail);
      notify(
        detail +
          (result.failed
            ? " · Пропущено " +
              result.failed +
              ". Проверьте доступ, изменения файлов и наличие другой копии."
            : " · Готово"),
      );
      if (action === "stage" && report) {
        const files = all.filter((i) => !done.has(i.id));
        const counts = new Map<number, number>();
        files.forEach((i) => {
          if (i.group) counts.set(i.group, (counts.get(i.group) || 0) + 1);
        });
        setReport({
          ...report,
          files: files.map((i) =>
            i.group && counts.get(i.group) === 1 ? { ...i, group: null } : i,
          ),
        });
      } else if (action === "restore") setReport(undefined);
      reset();
      await loadVault();
      info();
    } catch (e) {
      notify(e);
    } finally {
      setBusy(false);
    }
  }
  const desk = preview ? null : getCurrentWindow();
  const nav = (k: string) => {
    const [label] = pages[k];
    return (
      <button
        key={k}
        aria-label={label}
        title={label}
        className={"nav " + (page === k ? "chosen" : "")}
        aria-current={page === k ? "page" : undefined}
        disabled={scanning || busy}
        onClick={() => go(k)}
      >
        <Icon name={k} />
        <span className="navname">{label}</span>
        {k === "vault" && vault.length > 0 && <small>{vault.length}</small>}
      </button>
    );
  };
  const action = (title: string, target: string) => (
    <button className="link" onClick={() => launch(target)}>
      {title}
      <ArrowUpRight size={15} />
    </button>
  );
  const search = (ph: string) => (
    <label className="search">
      <Search size={16} />
      <input
        aria-label={ph}
        value={query}
        placeholder={ph}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(100);
        }}
      />
      {query && (
        <button aria-label="Очистить поиск" onClick={() => setQuery("")}>
          <X size={15} />
        </button>
      )}
    </label>
  );
  const title = (subtitle: string, refreshFn?: () => void) => (
    <header>
      {paint[page] && <Gem name={page} />}
      <div className="headingText">
        <h2>{names[page]}</h2>
        <p>{subtitle}</p>
      </div>
      {refreshFn && (
        <button className="soft" disabled={refresh || busy} onClick={refreshFn}>
          <RefreshCw size={16} className={refresh ? "spin" : ""} />
          {["speed", "apps", "vault"].includes(page)
            ? "Обновить"
            : "Проверить снова"}
        </button>
      )}
    </header>
  );
  const meter = (n: number, label: string, I: LucideIcon, color: string) => (
    <div className="meter">
      <I color={color} size={22} />
      <b>{label}</b>
      <strong>{Number.isFinite(n) ? Math.round(n) + "%" : "—"}</strong>
      <div className="bar">
        <i style={{ width: (n || 0) + "%", background: color }} />
      </div>
    </div>
  );
  const line = (
    I: LucideIcon,
    name: string,
    sub: string,
    right: React.ReactNode,
    color = "#83caff",
  ) => (
    <div className="line" key={name}>
      <I size={22} color={color} />
      <div className="text">
        <b>{name}</b>
        <small>{sub}</small>
      </div>
      {right}
    </div>
  );
  function orb(kind: string, label: string, callback: () => void) {
    return (
      <button className={"orb " + kind} aria-label={label} onClick={callback}>
        <span>{label}</span>
      </button>
    );
  }
  function intro() {
    const [description, features] = details[page];
    return (
      <div className={"welcome " + (scanning ? "running" : "")}>
        <div className="feature">
          <div className="art">
            {page === "smart" ? (
              <MonitorArt moving={motion} />
            ) : (
              <Gem name={page} />
            )}
          </div>
          <div className="copy">
            <h1>{names[page]}</h1>
            <p>{description}</p>
            {scanning ? (
              <div className="localScan" role="status">
                <b>{names[progress[1]] || "Подготовка"}</b>
                <small>
                  Проверено файлов · {progress[0].toLocaleString("ru")}
                </small>
                <div className="sweep" />
              </div>
            ) : (
              <ul>
                {features.map(([I, t]) => (
                  <li key={t}>
                    <span>
                      <I size={17} />
                    </span>
                    {t}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {scanning
          ? orb("stop", "Стоп", () => call("stop").catch(notify))
          : orb("start", "Сканировать", scan)}
        <div className="below">
          {!scanning &&
            (page === "smart"
              ? last && (
                  <button
                    className="hint"
                    onClick={() => {
                      if (report && scope === "smart") {
                        setOverview(true);
                        setHome(false);
                      } else go("history");
                    }}
                  >
                    <History size={14} />
                    Последняя проверка · {date(last.t)}
                  </button>
                )
              : page === "privacy"
                ? action("Настройки приватности", "privacy")
                : page === "clean"
                  ? action("Корзина Windows", "recycle")
                  : page === "space"
                    ? action("Память устройства", "storage")
                    : null)}
        </div>
      </div>
    );
  }
  function dashboard() {
    const phase = ["temp", "logs", "graphics", ""].includes(progress[1])
      ? "clean"
      : ["chrome", "edge", "firefox", "brave"].includes(progress[1])
        ? "privacy"
        : "files";
    const checked = scanning ? progress[0] : report?.checked || 0;
    const sections = ["clean", "privacy", "speed", "apps", "files"];
    const duplicateCount =
      personal.filter((i) => i.group).length -
      new Set(personal.filter((i) => i.group).map((i) => i.group)).size;
    const plural = new Intl.PluralRules("ru").select(duplicateCount);
    const values: Record<string, [string, string]> = {
      clean: [
        size(sum(tech.filter((i) => category(i) === "clean"))),
        "временных данных",
      ],
      privacy: [
        size(sum(tech.filter((i) => category(i) === "privacy"))),
        "кэша браузеров",
      ],
      speed: [sys ? String(sys.startup.length) : "—", "в автозагрузке"],
      apps: [sys ? String(sys.apps.length) : "—", "установлено"],
      files: [
        String(duplicateCount),
        plural === "one"
          ? "лишняя копия"
          : plural === "few"
            ? "лишние копии"
            : "лишних копий",
      ],
    };
    const state = (k: string) =>
      (k === "speed" || k === "apps") && refresh
        ? "reading"
        : !scanning
          ? "ready"
          : k === "speed" || k === "apps"
            ? refresh
              ? "reading"
              : "ready"
            : k === phase
              ? "working"
              : sections.indexOf(k) < sections.indexOf(phase)
                ? "checked"
                : "waiting";
    return (
      <div className={"care " + (scanning ? "checking" : "complete")}>
        <h2 aria-live="polite">
          {scanning ? "Проверяем компьютер…" : "Проверка завершена"}
        </h2>
        <small>
          {scanning ? (names[progress[1]] || "Подготовка") + " · " : ""}
          Проверено файлов: {checked.toLocaleString("ru")}
          {!scanning && report?.limited ? " · Достигнут лимит" : ""}
          {!scanning && report?.skipped
            ? " · Недоступно: " + report.skipped
            : ""}
        </small>
        <div className="board">
          {sections.map((k, i) => {
            const mode = state(k);
            return (
              <button
                key={k}
                className={"module " + mode}
                style={
                  { "--tint": paint[k][1], "--i": i } as React.CSSProperties
                }
                disabled={scanning}
                onClick={() => {
                  go(k);
                  if (k === "files" && duplicateCount) setFilter("duplicates");
                }}
              >
                <Gem name={k} />
                <span className="moduleTitle">{names[k]}</span>
                <div className="reading" key={mode}>
                  <strong>
                    {mode === "ready" ? (
                      <Count value={values[k][0]} motion={motion} />
                    ) : mode === "waiting" ? (
                      "…"
                    ) : mode === "checked" ? (
                      <Check size={26} />
                    ) : mode === "reading" ? (
                      "Проверяем…"
                    ) : (
                      names[progress[1]] || "Подготовка"
                    )}
                  </strong>
                  <span>
                    {mode === "ready"
                      ? values[k][1]
                      : mode === "checked"
                        ? "Проверено"
                        : mode === "waiting"
                          ? "Ожидает проверки"
                          : "Идёт проверка"}
                  </span>
                </div>
                {!scanning && <span className="inspect">Обзор</span>}
              </button>
            );
          })}
        </div>
        {scanning
          ? orb("stop", "Стоп", () => call("stop").catch(notify))
          : orb("review", "Смотреть", () => {
              reset();
              setOverview(false);
            })}
      </div>
    );
  }
  function space() {
    const groups = tabs
      .slice(1)
      .map((k) => ({ k, n: sum(items.filter((i) => i.kind === k)) }))
      .sort((a, b) => b.n - a.n);
    const total = sum(items);
    let offset = 0;
    return (
      <>
        {title("Размер файлов в личных папках текущего пользователя", scan)}
        <div className="chart">
          <div className="donut">
            <svg viewBox="0 0 220 220">
              <circle
                r="90"
                cx="110"
                cy="110"
                stroke="#424468"
                fill="none"
                strokeWidth="26"
              />
              {groups.map(({ k, n }, j) => {
                const p = (n / total) * 100,
                  start = offset;
                offset += p;
                return (
                  <circle
                    key={k}
                    r="90"
                    cx="110"
                    cy="110"
                    fill="none"
                    strokeWidth="27"
                    stroke={colors[j]}
                    pathLength="100"
                    strokeDasharray={Math.max(0.15, p - 0.55) + " 100"}
                    strokeDashoffset={-start}
                    onClick={() => setFilter(k)}
                  >
                    <title>
                      {names[k]} · {size(n)}
                    </title>
                  </circle>
                );
              })}
            </svg>
            <div>
              <strong>{size(total)}</strong>
              <small>Личные файлы</small>
            </div>
          </div>
          <div className="legend">
            {groups.map(({ k, n }, i) => (
              <button
                key={k}
                onClick={() => setFilter(filter === k ? "all" : k)}
                className={filter === k ? "on" : ""}
              >
                <i style={{ background: colors[i] }} />
                {names[k]}
                <b>{size(n)}</b>
                <ChevronRight size={15} />
              </button>
            ))}
          </div>
        </div>
      </>
    );
  }
  function results() {
    const sub: Record<string, string> = {
      smart:
        "Проверено файлов: " +
        report?.checked.toLocaleString("ru") +
        " · Кэш и временные файлы: " +
        size(sum(tech)),
      clean: "Временные данные старше " + days + " дн. · " + size(sum(items)),
      privacy: "Кэш браузеров · Закройте браузеры перед очисткой",
      files: "В личных папках · " + size(sum(items)),
      vault:
        "Файлы занимают место до окончательного удаления · " + size(sum(items)),
    };
    return (
      <>
        {page === "space"
          ? space()
          : title(sub[page], inVault ? loadVault : scan)}
        {!inVault && report && (report.limited || report.skipped > 0) && (
          <p className="warn">
            {report.limited ? "Достигнут лимит в 100 000 файлов. " : ""}
            Недоступных объектов: {report.skipped}
          </p>
        )}
        {page === "privacy" &&
          action("Параметры приватности Windows", "privacy")}
        {page === "clean" && action("Корзина Windows", "recycle")}
        {page !== "space" && items.length > 0 && (
          <div className="tabs">
            {tabs.map((k) => (
              <button
                key={k}
                className={filter === k ? "on" : ""}
                onClick={() => {
                  setFilter(k);
                  setLimit(100);
                }}
              >
                {names[k]}
              </button>
            ))}
          </div>
        )}
        {items.length > 0 && (
          <div className="tools">
            <label>
              <input
                type="checkbox"
                disabled={!bulk.length}
                checked={allMarked}
                onChange={() => mark(bulk, !allMarked)}
              />{" "}
              {bulk !== visible
                ? "Только кэш и очистка"
                : filter === "all"
                  ? "Все"
                  : names[filter]}{" "}
              ({bulk.length})
            </label>
            {page === "space" && filter !== "all" && (
              <button className="link" onClick={() => setFilter("all")}>
                Сбросить
              </button>
            )}
            {search("Поиск по пути")}
            {!inVault && filter !== "duplicates" && (
              <select
                aria-label="Сортировка"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="size">По размеру</option>
                <option value="name">По пути</option>
                <option value="date">Сначала старые</option>
              </select>
            )}
          </div>
        )}
        <div className="scroll" key={filter + query}>
          {!visible.length && (
            <div className="empty">
              {inVault && !items.length ? <ArchiveRestore /> : <Check />}
              {items.length
                ? "Совпадений нет"
                : inVault
                  ? "Хранилище пусто"
                  : "Подходящих файлов нет"}
            </div>
          )}
          {visible.slice(0, limit).map((i) => {
            const I = i.group
              ? Copy
              : i.kind === "videos"
                ? FileVideo
                : i.kind === "downloads"
                  ? Download
                  : i.kind === "logs"
                    ? FileText
                    : File;
            return (
              <div className="line file" key={i.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(i.id)}
                    onChange={(e) => mark([i], e.target.checked)}
                  />
                  <I size={20} color={i.group ? "#c6a9ff" : "#8accff"} />
                  <div className="text">
                    <b>{filename(i)}</b>
                    <small title={i.path}>{i.path}</small>
                  </div>
                </label>
                <small>
                  {inVault
                    ? date(i.staged! / 1e6)
                    : i.group
                      ? "Копии · " + i.group
                      : names[i.kind]}
                </small>
                <b>{size(i.size)}</b>
                {!inVault && (
                  <button
                    className="plain"
                    title="Открыть папку"
                    onClick={() => launch("show", i.id)}
                  >
                    <Folder size={17} />
                  </button>
                )}
              </div>
            );
          })}
          {visible.length > limit && (
            <button className="soft" onClick={() => setLimit(limit + 100)}>
              Показать ещё
            </button>
          )}
        </div>
        {items.length > 0 && (
          <footer>
            <div>
              <b>
                Выбрано: {picked.length} · {size(sum(picked))}
              </b>
              {picked.length > 0 && (
                <button className="link" onClick={() => select(new Set())}>
                  Снять выбор
                </button>
              )}
            </div>
            {inVault && (
              <button
                disabled={!picked.length || busy}
                className="soft"
                onClick={() => confirm("restore")}
              >
                Восстановить
              </button>
            )}
            <button
              disabled={!picked.length || busy}
              className={"soft " + (inVault ? "danger" : "accent")}
              onClick={() => confirm(inVault ? "purge" : "stage")}
            >
              {inVault ? <Trash2 size={17} /> : <ArchiveRestore size={17} />}
              {busy ? "Обработка…" : msg[inVault ? "purge" : "stage"]}
            </button>
          </footer>
        )}
      </>
    );
  }
  function system() {
    const apps = (sys?.apps || [])
      .filter((a) =>
        (a.name + " " + a.publisher)
          .toLowerCase()
          .includes(query.toLowerCase()),
      )
      .sort((a, b) =>
        sort === "name" ? a.name.localeCompare(b.name) : b.size - a.size,
      );
    return (
      <>
        {title(
          [sys?.hostName, sys?.os].filter(Boolean).join(" · ") ||
            "Сведения Windows",
          info,
        )}
        {!sys ? (
          <div className="empty">
            {refresh
              ? "Получаем сведения…"
              : "Нет данных. Попробуйте обновить сводку."}
          </div>
        ) : page === "speed" ? (
          <>
            <div className="meters">
              {meter(sys.cpu ?? NaN, "Процессор", Cpu, colors[0])}
              {meter(
                100 * (1 - sys.available / sys.ram),
                "Память",
                MemoryStick,
                colors[1],
              )}
              {meter(
                100 * (1 - sys.free / sys.total),
                "Диск " + sys.disk,
                HardDrive,
                colors[2],
              )}
            </div>
            <div className="scroll">
              {line(
                Layers,
                "Автозагрузка",
                sys.startup.join(", ") || "Нет записей",
                action("Управлять", "startup"),
                colors[3],
              )}
              {line(
                Wind,
                "Кэш DNS",
                "Обновить локальные записи сетевых адресов",
                <button className="link" onClick={() => confirm("dns")}>
                  Очистить
                </button>,
                colors[2],
              )}
              <h3>
                Процессы по объёму памяти {action("Диспетчер задач", "task")}
              </h3>
              {sys.processes.map((pr, i) => (
                <div className="process" key={i}>
                  <Monitor size={17} />
                  {pr.name}
                  <b>{size(pr.size)}</b>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="summary">
              {action("Удаление программ", "apps")}
              {action("Microsoft Store", "updates")}
              {action("Обновления Windows", "windows")}
            </div>
            <div className="tools">
              <b>Программы ({apps.length})</b>
              {search("Имя или издатель")}
              <select
                aria-label="Сортировка"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="size">По размеру</option>
                <option value="name">По имени</option>
              </select>
            </div>
            <div className="scroll">
              {apps.map((a, i) =>
                line(
                  Boxes,
                  a.name,
                  [a.publisher, a.version].filter(Boolean).join(" · "),
                  <b>{a.size ? size(a.size) : "—"}</b>,
                  colors[i % 6],
                ),
              )}
              {!apps.length && (
                <div className="empty">Программы не найдены</div>
              )}
            </div>
            <small>
              Данные из реестра. Удаление выполняется в параметрах Windows.
            </small>
          </>
        )}
      </>
    );
  }
  function toolbox() {
    const tools: [string, LucideIcon, string, string][] = [
      ["dns", Wind, "Кэш DNS", "Очистить кэш сетевых адресов"],
      ["startup", Layers, "Автозагрузка", "Управление запуском программ"],
      [
        "recycle",
        Trash2,
        "Корзина Windows",
        "Восстановление и удаление файлов",
      ],
      ["task", Cpu, "Диспетчер задач", "Просмотр процессов и нагрузки"],
      [
        "storage",
        HardDrive,
        "Память устройства",
        "Настройка контроля памяти Windows",
      ],
      ["updates", Boxes, "Microsoft Store", "Обновления приложений"],
      [
        "windows",
        RefreshCw,
        "Центр обновления Windows",
        "Проверка обновлений системы",
      ],
      [
        "privacy",
        LockKeyhole,
        "Конфиденциальность",
        "Разрешения и параметры Windows",
      ],
    ];
    return (
      <>
        {title(
          "Закрепите звёздочкой действия, которыми пользуетесь чаще всего.",
        )}
        <div className="scroll">
          {[true, false].map((flag) => (
            <React.Fragment key={String(flag)}>
              {tools.some(([id]) => favs.includes(id) === flag) && (
                <h3>{flag ? "Избранное" : "Другие инструменты"}</h3>
              )}
              {tools
                .filter(([id]) => favs.includes(id) === flag)
                .map(([id, I, label, sub], i) =>
                  line(
                    I,
                    label,
                    sub,
                    <>
                      <button
                        className="link"
                        onClick={() =>
                          id === "dns" ? confirm("dns") : launch(id)
                        }
                      >
                        {id === "dns" ? "Очистить" : "Открыть"}
                        <ArrowUpRight size={15} />
                      </button>
                      <button
                        className="plain"
                        aria-label={
                          (flag ? "Открепить " : "Закрепить ") + label
                        }
                        onClick={() => {
                          const updated = flag
                            ? favs.filter((x) => x !== id)
                            : [...favs, id];
                          setFavs(updated);
                          save("favorites", updated);
                        }}
                      >
                        <Star
                          size={18}
                          fill={flag ? "#ffc251" : "none"}
                          color={flag ? "#ffc251" : "currentColor"}
                        />
                      </button>
                    </>,
                    colors[i % 6],
                  ),
                )}
            </React.Fragment>
          ))}
        </div>
      </>
    );
  }
  function settings() {
    return page === "history" ? (
      <>
        {title("Последние 100 действий на этом компьютере")}
        <div className="scroll">
          {log.map((e) =>
            line(Clock3, e.title, e.detail, <small>{date(e.t)}</small>),
          )}
          {!log.length && (
            <div className="empty">
              <History />
              Здесь появятся результаты проверок
            </div>
          )}
        </div>
        {!!log.length && (
          <button className="soft" onClick={() => confirm("history")}>
            Очистить историю
          </button>
        )}
      </>
    ) : (
      <>
        {title("Параметры проверки и интерфейса")}
        <div className="scroll">
          {line(
            Monitor,
            "Тема оформления",
            "Для автоматического переключения выберите «Как в Windows»",
            <select
              aria-label="Тема оформления"
              value={theme.preference}
              onChange={(e) => theme.choose(e.target.value)}
            >
              {Object.entries(themes).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>,
          )}
          {line(
            Clock3,
            "Возраст временных файлов",
            "Для кэша браузеров, отчётов и временных данных",
            <select
              aria-label="Возраст"
              value={days}
              onChange={(e) => {
                setDays(+e.target.value);
                save("days", +e.target.value);
                setReport(undefined);
              }}
            >
              {[1, 3, 7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  {n} дн.
                </option>
              ))}
            </select>,
          )}
          {line(
            Sparkles,
            "Анимации",
            "Движение иллюстрации и переходы",
            <input
              type="checkbox"
              role="switch"
              aria-label="Анимации"
              checked={motion}
              onChange={() => {
                save("motion", !motion);
                setMotion(!motion);
              }}
            />,
            colors[1],
          )}
          {line(
            ShieldCheck,
            "Хранилище",
            "Файлы остаются на диске до удаления вручную",
            <button className="link" onClick={() => go("vault")}>
              {size(sum(vault))}
              <ChevronRight size={15} />
            </button>,
            colors[2],
          )}
          {line(
            History,
            "История",
            "Только на этом компьютере",
            <button className="link" onClick={() => go("history")}>
              Открыть
              <ChevronRight size={15} />
            </button>,
          )}
          <h3>О программе</h3>
          <p>CleanMyWindows 0.3.0 · Rust + Tauri</p>
          <p>
            Проверяем до 100 000 файлов в личных папках, кэше и временных
            данных. Большие файлы занимают от 100 МБ, давние не менялись более
            180 дней. Дубликаты определяем по размеру и SHA-256.
          </p>
        </div>
      </>
    );
  }
  const board = page === "smart" && (scanning || (!home && overview && known));
  const hero =
    board || scanning || (page === "smart" ? home : !known && !!details[page]);
  const hasSummary = !scanning && scope === "smart" && !!report;
  const back = () => {
    if (busy) return;
    if (hasSummary && !board) {
      reset();
      setPage("smart");
      setHome(false);
      setOverview(true);
    } else go("smart");
  };
  const texts: Record<string, string[]> = {
    stage: [
      "Переместить в хранилище?",
      "Файлы исчезнут из исходных папок. Чтобы освободить место, удалите их позже из хранилища. Закройте связанные приложения.",
    ],
    restore: [
      "Вернуть файлы?",
      "Если папка недоступна или имя занято, файл останется в хранилище.",
    ],
    purge: [
      "Удалить навсегда?",
      "Файлы будут удалены без корзины. Восстановить их в приложении будет невозможно.",
    ],
    dns: [
      "Очистить кэш DNS?",
      "Windows повторно запросит адреса сайтов при следующем подключении.",
    ],
    history: [
      "Очистить историю?",
      "Записи о проверках и действиях будут удалены. Файлы останутся на месте.",
    ],
    help: [
      "Как работает проверка",
      "Проверка ничего не удаляет. Выберите файлы в результатах и переместите в хранилище. Затем восстановите их или удалите навсегда. Параметры запуска, обновлений и удаления программ открываются в Windows.",
    ],
  };
  return (
    <div
      className={
        "shell " +
        (hero && !board ? "wide " : "compact ") +
        (!motion ? "still" : "")
      }
      data-page={page}
      style={{ "--tone": paint[page]?.[1] || "#e100dc" } as React.CSSProperties}
    >
      <aside>
        <div className="brand" data-tauri-drag-region>
          <span>CleanMyWindows</span>
        </div>
        <nav>{Object.keys(pages).slice(0, 8).map(nav)}</nav>
        <div className="lower">
          {nav("vault")}
          {nav("history")}
          {nav("settings")}
        </div>
        <button
          className="disk"
          disabled={scanning || busy}
          onClick={() => go("space")}
        >
          <b>
            <HardDrive size={17} />
            Диск {sys?.disk || "Windows"}
            <ChevronRight size={15} />
          </b>
          <div className="bar">
            <i
              style={{
                width: sys?.total
                  ? (1 - sys.free / sys.total) * 100 + "%"
                  : "0%",
              }}
            />
          </div>
          <small>
            {sys?.total
              ? size(sys.free) + " свободно из " + size(sys.total)
              : refresh
                ? "Загрузка…"
                : "Нет данных"}
          </small>
        </button>
      </aside>
      <main>
        <div
          className="top"
          data-tauri-drag-region
          onDoubleClick={(e) => {
            if (e.target === e.currentTarget) desk?.toggleMaximize();
          }}
        >
          {(!hero || (board && !scanning)) && (
            <button className="plain" disabled={busy} onClick={back}>
              <ArrowLeft size={16} />
              {board ? "Начать заново" : hasSummary ? "К сводке" : "На главную"}
            </button>
          )}
          {preview && <small>Деморежим</small>}
          {(!hero || board) && <span className="caption">{names[page]}</span>}
          <button
            className="help"
            aria-label="Справка"
            onClick={() => confirm("help")}
          >
            <CircleHelp size={18} />
          </button>
          <button aria-label="Свернуть" onClick={() => desk?.minimize()}>
            <Minus size={16} />
          </button>
          <button
            aria-label="Развернуть"
            onClick={() => desk?.toggleMaximize()}
          >
            <Square size={13} />
          </button>
          <button aria-label="Закрыть" onClick={() => desk?.close()}>
            <X size={17} />
          </button>
        </div>
        <section
          key={page + (board ? "board" : hero ? "hero" : "panel")}
          className={hero ? "stage" : "panel"}
        >
          {hero
            ? board
              ? dashboard()
              : intro()
            : page === "tools"
              ? toolbox()
              : ["apps", "speed"].includes(page)
                ? system()
                : ["history", "settings"].includes(page)
                  ? settings()
                  : known
                    ? results()
                    : intro()}
        </section>
        {toast && (
          <button role="status" className="toast" onClick={() => setToast("")}>
            {toast}
            <X size={16} />
          </button>
        )}
      </main>
      <dialog ref={modal} onCancel={() => confirm("")}>
        <h2>{texts[dialog]?.[0]}</h2>
        <p>{texts[dialog]?.[1]}</p>
        {msg[dialog] && (
          <>
            <b>
              Выбрано: {picked.length} · {size(sum(picked))}
            </b>
            {dialog === "stage" &&
              picked.some((i) => category(i) === "files") && (
                <p className="warn">
                  Вы выбрали личные файлы. Проверьте список.
                </p>
              )}
            <div className="review">
              {picked.map((i) => (
                <small key={i.id}>{i.path}</small>
              ))}
            </div>
          </>
        )}
        <div className="buttons">
          <button className="soft" autoFocus onClick={() => confirm("")}>
            {dialog === "help" ? "Понятно" : "Отмена"}
          </button>
          {dialog !== "help" && (
            <button
              className={"soft " + (dialog === "purge" ? "danger" : "accent")}
              onClick={() => {
                if (msg[dialog]) return apply();
                if (dialog === "history") {
                  save("history", []);
                  setLog([]);
                } else launch("dns");
                confirm("");
              }}
            >
              {msg[dialog] || "Очистить"}
            </button>
          )}
        </div>
      </dialog>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
