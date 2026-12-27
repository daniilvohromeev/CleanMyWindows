import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Sparkles,
  CircleDot,
  Cloud,
  Lightbulb,
  Camera,
  Mic,
  MapPin,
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
import { Select, ScrollBox } from "./Controls";
import { Uninstall } from "./Uninstall";
import { type Product } from "./api";
import { PersonalLens } from "./Lens";
import "./style.css";
import "./controls.css";
import {
  DiskView,
  Remnants,
  Performance,
  type DiskPage,
  type Mode,
} from "./Workspace";

const pages: Record<string, [string, LucideIcon, string]> = {
  smart: ["Умная проверка", Sparkles, "#4ba7ff"],
  clean: ["Очистка", BrushCleaning, "#2fd5ed"],
  privacy: ["Приватность", LockKeyhole, "#a97bff"],
  speed: ["Быстродействие", Gauge, "#fb8759"],
  apps: ["Приложения", Blocks, "#f46caa"],
  files: ["Мои файлы", FolderOpen, "#f8b937"],
  space: ["Анализ диска", ChartPie, "#48d7ae"],
  cloud: ["Облако", Cloud, "#1dafff"],
  tools: ["Мои инструменты", Wrench, "#879cfc"],
  assistant: ["Помощник", Lightbulb, "#1dafff"],
  vault: ["Файлы из прошлых версий", ArchiveRestore, "#91a7ca"],
  settings: ["Настройки", Settings, "#91a7ca"],
  history: ["История", History, "#91a7ca"],
};
const iconTint = (color: string) =>
  ({ "--icon": color }) as React.CSSProperties;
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
  installers: "Установщики",
  lost: "Потеряшки",
  ...Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, v[0]])),
};
const msg: Record<string, string> = {
  release: "Только в облаке",
  delete: "Удалить навсегда",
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
      {name === "settings" ? <I size={20} /> : <RailIcon name={name} />}
    </span>
  );
}
const details: Record<string, [string, [LucideIcon, string][]]> = {
  cloud: [
    "Найдите локальные копии файлов OneDrive. Закреплённые файлы останутся на компьютере.",
    [
      [Cloud, "OneDrive для Windows"],
      [HardDrive, "Размер локальных копий"],
      [FolderOpen, "Доступ через интернет"],
    ],
  ],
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
  const [mapView, setMapView] = useState(false);
  const [disk, setDisk] = useState<DiskPage>();
  const [mode, setMode] = useState<Mode>("overview");
  function manage(tab: Mode) {
    go("speed");
    setMode(tab);
  }
  const clearProgress = () => setProgress([0, ""]);
  const [uninstall, setUninstall] = useState<Product>();
  const [favs, setFavs] = useState<string[]>(() =>
    read("favorites", ["dns", "startup", "task"]),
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
    read<
      {
        t: number;
        title: string;
        detail: string;
        bytes?: number;
        files?: number;
      }[]
    >("history", []),
  );
  const last = log.find((e) => e.title === names.smart);
  const modal = useRef<HTMLDialogElement>(null);
  const notify = (x: unknown) => setToast(String(x));
  function record(title: string, detail: string, bytes = 0, files = 0) {
    setLog((prev) => {
      const entries = [
        { t: now(), title, detail, bytes, files },
        ...prev,
      ].slice(0, 100);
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
    setMapView(false);
    setMode("overview");
    setHome(k === "smart");
    setOverview(false);
    if (k === "vault") loadVault();
    if (["apps", "speed", "assistant"].includes(k)) info();
  }
  async function scan(showMap = false) {
    reset();
    setScanning(true);
    setProgress([0, ""]);
    setToast("");
    if (page === "smart") info();
    try {
      const result = await call<Report>("analyze", { days, scope: page });
      setOverview(page === "smart");
      setReport(result);
      setMapView(showMap);
      setScope(page);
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
  const isCloud = page === "cloud";
  const items = inVault
    ? vault
    : page === "smart"
      ? all.filter(
          (i) =>
            category(i) !== "files" || i.group || i.size >= 100 * 1024 ** 2,
        )
      : all.filter((i) => category(i) === page);
  const known =
    inVault ||
    (!!report && ((scope === "smart" && !isCloud) || scope === page));
  const old = (i: Item) => now() - i.modified / 1e6 > 180 * 86400000;
  const matches = (i: Item, k: string) =>
    k === "all" ||
    i.kind === k ||
    category(i) === k ||
    (k === "duplicates" && i.group) ||
    (k === "large" && i.size >= 100 * 1024 ** 2) ||
    (k === "old" && old(i)) ||
    (k === "installers" &&
      i.kind === "downloads" &&
      /\.(msi|msix|msixbundle|appx|exe)$/i.test(i.path));
  const tabs =
    page === "files"
      ? ["all", "duplicates", "large", "old", "downloads", "installers", "lost"]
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
  const remaining = new Map<number, number>();
  for (const item of all)
    if (item.group && !selected.has(item.id))
      remaining.set(item.group, (remaining.get(item.group) || 0) + 1);
  const protectedCopy = (item: Item) =>
    !inVault &&
    !!item.group &&
    !selected.has(item.id) &&
    (remaining.get(item.group) || 0) <= 1;
  const allMarked =
    bulk.some((i) => selected.has(i.id)) &&
    bulk.every((i) => selected.has(i.id) || protectedCopy(i));
  const partial = !allMarked && bulk.some((i) => selected.has(i.id));

  function mark(files: Item[], value: boolean) {
    const next = new Set(selected);
    const available = new Map(remaining);
    for (const i of files) {
      if (value && i.group && !inVault && !selected.has(i.id)) {
        const left = available.get(i.group) || 0;
        if (left <= 1) continue;
        available.set(i.group, left - 1);
      }
      if (value) next.add(i.id);
      else next.delete(i.id);
    }
    select(next);
  }
  async function apply() {
    const action = dialog;
    const chosen = new Set(selected);
    confirm("");
    setBusy(true);
    try {
      const result = await call<Outcome>("apply", {
        ids: [...chosen],
        action,
      });
      const done = new Set(result.success);
      if (done.size) setDisk(undefined);
      const detail =
        done.size +
        " из " +
        selected.size +
        " · " +
        size(sum(picked.filter((i) => done.has(i.id))));
      const deleting = action === "delete" || action === "purge";
      record(
        msg[action],
        detail,
        deleting ? sum(picked.filter((i) => done.has(i.id))) : 0,
        deleting ? done.size : 0,
      );
      notify(
        (action === "release"
          ? "Только в облаке: "
          : action === "restore"
            ? "Восстановлено: "
            : "Удалено без корзины: ") +
          detail +
          (result.failed
            ? " · Пропущено " +
              result.failed +
              ". Проверьте доступ, изменения файлов и наличие другой копии."
            : " · Готово"),
      );
      if ((action === "delete" || action === "release") && report) {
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
      if (inVault) await loadVault();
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
      </button>
    );
  };
  const action = (title: string, target: string) => (
    <button className="link" onClick={() => launch(target)}>
      {title}
      <ArrowUpRight size={16} />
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
          <X size={16} />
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
      {page === "files" && known && filter !== "lost" && (
        <button
          className="soft"
          disabled={busy}
          onClick={() => setMapView(true)}
        >
          <CircleDot size={17} />
          Карта
        </button>
      )}
      {refreshFn && (
        <button
          className="soft"
          disabled={refresh || busy}
          onClick={() => refreshFn()}
        >
          <RefreshCw size={16} className={refresh ? "spin" : ""} />
          {["speed", "apps", "vault", "assistant"].includes(page)
            ? "Обновить"
            : "Проверить снова"}
        </button>
      )}
    </header>
  );
  const meter = (n: number, label: string, I: LucideIcon, color: string) => (
    <div className="meter">
      <I style={iconTint(color)} size={22} />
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
      <I size={22} style={iconTint(color)} />
      <div className="text">
        <b>{name}</b>
        <small>{sub}</small>
      </div>
      {right}
    </div>
  );
  function orb(kind: string, label: string, callback: () => void) {
    return (
      <div className="orbWrap">
        <button className={"orb " + kind} aria-label={label} onClick={callback}>
          <span>{label}</span>
        </button>
      </div>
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
              <Gem name={page} hero />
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
                      <I size={18} />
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
          : orb("start", "Сканировать", () => scan())}
        <div className="below">
          {!scanning &&
            (page === "smart" ? (
              last && (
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
            ) : isCloud ? (
              action("Открыть OneDrive", "onedrive")
            ) : page === "privacy" ? (
              action("Настройки приватности", "privacy")
            ) : page === "files" ? (
              <div className="fileActions">
                <button className="hint" onClick={() => scan(true)}>
                  <CircleDot size={16} />
                  Карта файлов
                </button>
                <button className="hint" onClick={() => setFilter("lost")}>
                  Найти потеряшки
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : null)}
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
                <Gem name={k} card />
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
  function results() {
    if (page === "files" && mapView && report)
      return (
        <>
          <header>
            <Gem name="files" />
            <div className="headingText">
              <h2>Мои файлы</h2>
              <p>
                {report.limited
                  ? "Показаны первые 100 000 записей проверки"
                  : "Карта личных папок"}{" "}
                · {size(sum(personal))}
              </p>
            </div>
            <button className="soft" disabled={busy} onClick={() => scan(true)}>
              <RefreshCw size={16} />
              Проверить снова
            </button>
          </header>
          <PersonalLens
            report={report}
            selection={{
              selected,
              toggle: (item) => mark([item], !selected.has(item.id)),
              protectedCopy,
              busy,
            }}
            notify={notify}
            show={(id) => launch("show", id)}
            motion={motion}
            clear={() => select(new Set())}
            remove={() => confirm("delete")}
            total={sum(picked)}
          />
        </>
      );

    const sub: Record<string, string> = {
      smart:
        "Проверено файлов: " +
        report?.checked.toLocaleString("ru") +
        " · Кэш и временные файлы: " +
        size(sum(tech)),
      clean: "Временные данные старше " + days + " дн. · " + size(sum(items)),
      privacy: "Кэш браузеров · Закройте браузеры перед очисткой",
      files: "В личных папках · " + size(sum(items)),
      cloud: "Локальные копии OneDrive · " + size(sum(items)),
      vault:
        "Файлы занимают место до окончательного удаления · " + size(sum(items)),
    };
    return (
      <>
        {title(
          filter === "lost"
            ? "Следы программ, которые могли быть удалены"
            : sub[page],
          filter === "lost" ? undefined : inVault ? loadVault : scan,
        )}
        {filter !== "lost" &&
          !inVault &&
          report &&
          (report.limited || report.skipped > 0) && (
            <p className="warn">
              {report.limited ? "Достигнут лимит в 100 000 файлов. " : ""}
              Недоступных объектов: {report.skipped}
            </p>
          )}
        {page === "privacy" && (
          <div className="summary">
            {action("Разрешения", "privacy")}
            {action("Камера", "camera")}
            {action("Микрофон", "microphone")}
            {action("Геолокация", "location")}
          </div>
        )}
        {isCloud && action("Открыть OneDrive", "onedrive")}
        {page === "clean" && (
          <small>Выбранные файлы удаляются навсегда после подтверждения.</small>
        )}
        {!isCloud && (items.length > 0 || page === "files") && (
          <div className="tabs">
            {tabs.map((k) => (
              <button
                key={k}
                disabled={busy}
                aria-pressed={filter === k}
                className={filter === k ? "on" : ""}
                onClick={() => {
                  if (k === "lost" || filter === "lost") {
                    reset();
                    if (k !== "lost" && !known) {
                      return;
                    }
                  }
                  setFilter(k);
                  setLimit(100);
                }}
              >
                {names[k]}
              </button>
            ))}
          </div>
        )}
        {filter === "lost" ? (
          <Remnants
            progress={progress}
            clearProgress={clearProgress}
            lock={setBusy}
            refresh={() => {
              setDisk(undefined);
              info();
            }}
            notify={notify}
            record={record}
          />
        ) : (
          <>
            {" "}
            {items.length > 0 && (
              <div className="tools">
                <label>
                  <input
                    type="checkbox"
                    ref={(el) => {
                      if (el) el.indeterminate = partial;
                    }}
                    disabled={busy || !bulk.length || bulk.every(protectedCopy)}
                    checked={allMarked}
                    onChange={() => mark(bulk, !allMarked)}
                  />{" "}
                  {bulk !== visible
                    ? "Только кэш и очистка"
                    : filter === "duplicates"
                      ? "Лишние копии"
                      : filter === "all"
                        ? "Все"
                        : names[filter]}{" "}
                  ({bulk.length})
                </label>
                {search("Поиск по пути")}
                {!inVault && filter !== "duplicates" && (
                  <Select
                    label="Сортировка"
                    value={sort}
                    change={setSort}
                    options={{
                      size: "По размеру",
                      name: "По пути",
                      date: "Сначала старые",
                    }}
                  />
                )}
              </div>
            )}
            {filter === "duplicates" && visible.length > 0 && (
              <small className="copyNote">
                В каждой группе останется хотя бы один файл.
              </small>
            )}
            <ScrollBox label={names[page]} key={filter + query}>
              {!visible.length && (
                <div className="empty">
                  {inVault && !items.length ? <ArchiveRestore /> : <Check />}
                  {items.length
                    ? "Совпадений нет"
                    : inVault
                      ? "Больше нет файлов из предыдущих версий"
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
                  <div
                    className={"line file" + (protectedCopy(i) ? " kept" : "")}
                    key={i.id}
                    title={protectedCopy(i) ? "Эта копия останется" : undefined}
                  >
                    <label>
                      <input
                        type="checkbox"
                        disabled={busy || protectedCopy(i)}
                        aria-label={i.path}
                        checked={selected.has(i.id)}
                        onChange={(e) => mark([i], e.target.checked)}
                      />
                      <I
                        size={20}
                        style={iconTint(i.group ? "#c6a9ff" : "#8accff")}
                      />
                      <div className="text">
                        <b>{filename(i)}</b>
                        <small title={i.path}>{i.path}</small>
                      </div>
                    </label>
                    <small>
                      {inVault
                        ? date(i.staged! / 1e6)
                        : i.group
                          ? (protectedCopy(i) ? "Останется · " : "Копии · ") +
                            i.group
                          : names[i.kind]}
                    </small>
                    <b>{size(i.size)}</b>
                    {!inVault && (
                      <button
                        className="plain"
                        title="Открыть папку"
                        onClick={() => launch("show", i.id)}
                      >
                        <Folder size={18} />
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
            </ScrollBox>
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
                  className={isCloud ? "soft accent" : "soft danger"}
                  onClick={() =>
                    confirm(isCloud ? "release" : inVault ? "purge" : "delete")
                  }
                >
                  {isCloud ? <Cloud size={18} /> : <Trash2 size={18} />}
                  {busy
                    ? "Обработка…"
                    : isCloud
                      ? "Только в облаке"
                      : "Удалить"}
                </button>
              </footer>
            )}
          </>
        )}
      </>
    );
  }
  function system() {
    if (page === "speed" && mode !== "overview")
      return (
        <>
          {title(
            mode === "startup"
              ? "Управление запуском при входе в Windows"
              : "Использование памяти и процессора",
          )}
          <Performance
            key={mode}
            mode={mode}
            open={setMode}
            refresh={info}
            notify={notify}
            record={record}
          />
        </>
      );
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
        {page === "speed" && (
          <div className="tabs">
            <button className="on">Обзор</button>
            <button onClick={() => setMode("startup")}>Автозагрузка</button>
            <button onClick={() => setMode("task")}>Диспетчер задач</button>
          </div>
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
            <ScrollBox label={names[page]}>
              {line(
                Layers,
                "Автозагрузка",
                sys.startup.join(", ") || "Нет записей",
                <button className="link" onClick={() => manage("startup")}>
                  Управлять
                  <ChevronRight size={16} />
                </button>,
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
                Процессы по объёму памяти{" "}
                <button className="link" onClick={() => setMode("task")}>
                  Все процессы
                  <ChevronRight size={16} />
                </button>
              </h3>
              {sys.processes.map((pr, i) => (
                <div className="process" key={i}>
                  <Monitor size={18} />
                  {pr.name}
                  <b>{size(pr.size)}</b>
                </div>
              ))}
            </ScrollBox>
          </>
        ) : (
          <>
            <div className="summary">
              {action("Параметры Windows", "apps")}
              {action("Microsoft Store", "updates")}
              {action("Обновления Windows", "windows")}
            </div>
            <div className="tools">
              <b>Программы ({apps.length})</b>
              {search("Поиск программ")}
              <Select
                label="Сортировка"
                value={sort}
                change={setSort}
                options={{ size: "По размеру", name: "По имени" }}
              />
            </div>
            <ScrollBox label={names[page]}>
              {apps.map((a, i) => (
                <div className="line appRow" key={a.id}>
                  <Boxes size={22} style={iconTint(colors[i % 6])} />
                  <div className="text">
                    <b title={a.name}>{a.name}</b>
                    <small>
                      {[a.publisher, a.version].filter(Boolean).join(" · ")}
                    </small>
                  </div>
                  <b>{a.size ? size(a.size) : "—"}</b>
                  <button
                    className="soft inspectApp"
                    aria-label={"Удалить " + a.name}
                    onClick={() => setUninstall(a)}
                  >
                    <Trash2 size={16} />
                    Удалить
                  </button>
                </div>
              ))}
              {!apps.length && (
                <div className="empty">Программы не найдены</div>
              )}
            </ScrollBox>
            <small>
              Перед удалением проверьте файлы, ключи реестра и остальные связи
              программы.
            </small>
          </>
        )}
      </>
    );
  }
  function assistant() {
    const large = personal.filter((i) => i.size >= 100 * 1024 ** 2);
    const copies = personal.filter((i) => i.group);
    return (
      <>
        {title(
          "Рекомендации по последней проверке и текущему состоянию Windows",
          info,
        )}
        {sys && (
          <div className="meters">
            {meter(
              100 * (1 - sys.free / sys.total),
              "Диск " + sys.disk,
              HardDrive,
              colors[0],
            )}
            {meter(
              100 * (1 - sys.available / sys.ram),
              "Память",
              MemoryStick,
              colors[1],
            )}
          </div>
        )}
        <ScrollBox label="Рекомендации">
          {line(
            Sparkles,
            "Умная проверка",
            last
              ? "Последняя проверка · " + date(last.t)
              : "Проверьте компьютер, чтобы увидеть рекомендации",
            <button className="link" onClick={() => go("smart")}>
              Открыть
              <ChevronRight size={16} />
            </button>,
          )}
          {scope === "smart" && report && (
            <>
              {line(
                BrushCleaning,
                "Временные файлы",
                size(sum(tech.filter((i) => category(i) === "clean"))) +
                  " · Проверьте перед удалением",
                <button className="link" onClick={() => go("clean")}>
                  Посмотреть
                </button>,
              )}
              {line(
                Copy,
                "Повторяющиеся файлы",
                "Групп дубликатов: " + new Set(copies.map((i) => i.group)).size,
                <button
                  className="link"
                  onClick={() => {
                    go("files");
                    setFilter("duplicates");
                  }}
                >
                  Проверить
                </button>,
              )}
              {line(
                HardDrive,
                "Большие файлы",
                size(sum(large)) + " · От 100 МБ",
                <button
                  className="link"
                  onClick={() => {
                    go("files");
                    setFilter("large");
                  }}
                >
                  Посмотреть
                </button>,
              )}
            </>
          )}
          {sys &&
            line(
              Layers,
              "Автозагрузка",
              "Записей при входе: " + sys.startup.length,
              <button className="link" onClick={() => manage("startup")}>
                Управлять
                <ChevronRight size={16} />
              </button>,
            )}
          {line(
            Cloud,
            "OneDrive",
            "Освободите место, сохранив файлы онлайн",
            <button className="link" onClick={() => go("cloud")}>
              Открыть
            </button>,
          )}
        </ScrollBox>
      </>
    );
  }
  function toolbox() {
    const entries: [string, LucideIcon, string, string][] = [
      [
        "camera",
        Camera,
        "Камера",
        "Просмотр и изменение разрешений приложений",
      ],
      ["microphone", Mic, "Микрофон", "Доступ приложений к записи звука"],
      ["location", MapPin, "Геолокация", "Доступ приложений к расположению"],
      ["dns", Wind, "Кэш DNS", "Очистить кэш сетевых адресов"],
      ["startup", Layers, "Автозагрузка", "Управление запуском программ"],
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
    const tools = entries.filter(([, , name, hint]) =>
      (name + " " + hint).toLowerCase().includes(query.toLowerCase()),
    );
    return (
      <>
        {title(
          "Закрепите звёздочкой действия, которыми пользуетесь чаще всего.",
        )}
        <div className="tools">
          <b>Инструменты ({tools.length})</b>
          {search("Поиск инструментов")}
        </div>
        <ScrollBox label={names[page]}>
          {!tools.length && <div className="empty">Инструменты не найдены</div>}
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
                          id === "dns"
                            ? confirm("dns")
                            : id === "startup" || id === "task"
                              ? manage(id)
                              : launch(id)
                        }
                      >
                        {id === "dns" ? "Очистить" : "Открыть"}
                        {id === "task" || id === "startup" ? (
                          <ChevronRight size={16} />
                        ) : (
                          <ArrowUpRight size={16} />
                        )}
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
                          style={iconTint(flag ? "#ffc251" : "currentColor")}
                        />
                      </button>
                    </>,
                    colors[i % 6],
                  ),
                )}
            </React.Fragment>
          ))}
        </ScrollBox>
      </>
    );
  }
  function settings() {
    return page === "history" ? (
      <>
        {title("Последние 100 действий на этом компьютере")}
        <div className="summary activity">
          {[
            [
              "Удалено данных",
              size(log.reduce((n, e) => n + (e.bytes || 0), 0)),
            ],
            ["Удалено файлов", log.reduce((n, e) => n + (e.files || 0), 0)],
            [
              "Удалено программ",
              log.filter((e) => e.title === "Удаление программы").length,
            ],
          ].map(([label, n]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{n}</b>
            </div>
          ))}
        </div>
        <ScrollBox label={names[page]}>
          {log.map((e, i) => (
            <div className="line" key={e.t + "-" + i}>
              <Clock3 size={20} />
              <div className="text">
                <b>{e.title}</b>
                <small>{e.detail}</small>
              </div>
              <small>{date(e.t)}</small>
            </div>
          ))}
          {!log.length && (
            <div className="empty">
              <History />
              Здесь появятся результаты проверок
            </div>
          )}
        </ScrollBox>
        {!!log.length && (
          <button className="soft" onClick={() => confirm("history")}>
            Очистить историю
          </button>
        )}
      </>
    ) : (
      <>
        {title("Параметры проверки и интерфейса")}
        <ScrollBox label={names[page]}>
          {line(
            Monitor,
            "Тема оформления",
            "Системная, светлая или тёмная",
            <Select
              label="Тема оформления"
              value={theme.preference}
              change={theme.choose}
              options={themes}
            />,
          )}
          {line(
            Clock3,
            "Возраст временных файлов",
            "Для кэша браузеров, отчётов и временных данных",
            <Select
              label="Возраст"
              value={String(days)}
              change={(value) => {
                setDays(+value);
                save("days", +value);
                setReport(undefined);
              }}
              options={Object.fromEntries(
                [1, 3, 7, 14, 30].map((n) => [n, n + " дн."]),
              )}
            />,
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
          {vault.length > 0 &&
            line(
              ShieldCheck,
              "Файлы из прошлых версий",
              "Восстановить или удалить ранее перемещённые файлы",
              <button className="link" onClick={() => go("vault")}>
                {size(sum(vault))}
                <ChevronRight size={16} />
              </button>,
              colors[2],
            )}
          {line(
            History,
            "История",
            "Только на этом компьютере",
            <button className="link" onClick={() => go("history")}>
              Открыть
              <ChevronRight size={16} />
            </button>,
          )}
          <h3>О программе</h3>
          <p>CleanMyWindows 0.6.1 · Rust + Tauri</p>
          <p>
            Карта диска охватывает весь системный том. В быстрой проверке
            анализируем до 100 000 файлов в личных папках, кэше и временных
            данных. Большие файлы занимают от 100 МБ, давние не менялись более
            180 дней. Дубликаты определяем по размеру и SHA-256.
          </p>
        </ScrollBox>
      </>
    );
  }
  const board = page === "smart" && (scanning || (!home && overview && known));
  const hero =
    board ||
    scanning ||
    (page === "smart" ? home : !known && filter !== "lost" && !!details[page]);
  const hasSummary = !scanning && scope === "smart" && !!report;
  const back = () => {
    if (busy) return;
    if (mapView) {
      setMapView(false);
      return;
    }
    if (page === "speed" && mode !== "overview") {
      setMode("overview");
      return;
    }
    if (filter === "lost") {
      reset();
      return;
    }
    if (inVault) {
      go("settings");
      return;
    }
    if (hasSummary && !board) {
      reset();
      setPage("smart");
      setHome(false);
      setOverview(true);
    } else go("smart");
  };
  const texts: Record<string, string[]> = {
    release: [
      "Оставить файлы только в OneDrive?",
      "Windows получит запрос освободить локальные копии. Для повторного открытия потребуется интернет. Перед подтверждением дождитесь завершения синхронизации.",
    ],
    delete: [
      "Удалить выбранные файлы?",
      "Файлы будут удалены сразу, без корзины. Отменить удаление нельзя.",
    ],
    restore: [
      "Вернуть файлы?",
      "Если папка недоступна или имя занято, файл останется на месте.",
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
      "Нажмите «Удалить» и сверьте пути. После подтверждения файлы удаляются без корзины. Для удаления программы откройте «Приложения» и проверьте список связанных данных.",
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
        <nav>{Object.keys(pages).slice(0, 9).map(nav)}</nav>
        <div className="lower">
          {nav("assistant")}
          {nav("history")}
          {nav("settings")}
        </div>
        <button
          className="disk"
          disabled={scanning || busy}
          onClick={() => go("space")}
        >
          <b>
            <HardDrive size={18} />
            Диск {sys?.disk || "Windows"}
            <ChevronRight size={16} />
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
              {mapView
                ? "К списку"
                : page === "speed" && mode !== "overview"
                  ? "К обзору"
                  : filter === "lost"
                    ? "К файлам"
                    : inVault
                      ? "К настройкам"
                      : board
                        ? "Начать заново"
                        : hasSummary
                          ? "К сводке"
                          : "На главную"}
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
            <Square size={14} />
          </button>
          <button aria-label="Закрыть" onClick={() => desk?.close()}>
            <X size={18} />
          </button>
        </div>
        <section
          key={page + (board ? "board" : hero ? "hero" : "panel")}
          className={hero ? "stage" : "panel"}
        >
          {hero ? (
            board ? (
              dashboard()
            ) : (
              intro()
            )
          ) : page === "space" ? (
            <DiskView
              sys={sys}
              snapshot={disk}
              save={setDisk}
              progress={progress}
              clearProgress={clearProgress}
              notify={notify}
              record={record}
              lock={setBusy}
              motion={motion}
              openFiles={() => {
                go("files");
                if (report && (scope === "smart" || scope === "files"))
                  setMapView(true);
              }}
            />
          ) : page === "assistant" ? (
            assistant()
          ) : page === "tools" ? (
            toolbox()
          ) : ["apps", "speed"].includes(page) ? (
            system()
          ) : ["history", "settings"].includes(page) ? (
            settings()
          ) : known || filter === "lost" ? (
            results()
          ) : (
            intro()
          )}
        </section>
        {toast && (
          <button role="status" className="toast" onClick={() => setToast("")}>
            {toast}
            <X size={16} />
          </button>
        )}
      </main>
      {uninstall && (
        <Uninstall
          app={uninstall}
          close={() => {
            setUninstall(undefined);
            info();
          }}
          complete={(result) => {
            setSys((current) =>
              current
                ? {
                    ...current,
                    apps: current.apps.filter((a) => a.id !== uninstall.id),
                  }
                : current,
            );
            setDisk(undefined);
            setReport(undefined);
            record(
              "Удаление программы",
              uninstall.name + " · Дополнительно удалено: " + result.removed,
            );
          }}
        />
      )}
      <dialog ref={modal} onCancel={() => confirm("")}>
        <h2>{texts[dialog]?.[0]}</h2>
        <p>{texts[dialog]?.[1]}</p>
        {msg[dialog] && (
          <>
            <b>
              Выбрано: {picked.length} · {size(sum(picked))}
            </b>
            {dialog === "delete" &&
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
              className={
                "soft " +
                (dialog === "purge" || dialog === "delete"
                  ? "danger"
                  : "accent")
              }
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
