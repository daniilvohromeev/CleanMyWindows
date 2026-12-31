import { Locations, showLocation } from "./Locations";
import { fileGlyph } from "./fileGlyph";
import { version as appVersion } from "../package.json";
import {
  Preferences,
  ExplorerSetting,
  ProfileReset,
  SystemTools,
  useSystemUI,
  type Destination,
} from "./Preferences";
import { ScreenCover, ScreenStart } from "./Screen";
import { Help, ErrorHelp } from "./Help";
import { migrate } from "./profile";
import { CloudSources, accountName, type CloudAccount } from "./CloudSources";
import { Upkeep } from "./Upkeep";
import { LaunchItems } from "./LaunchItems";
import {
  ScanOptions,
  ResetScan,
  scopeState,
  ScanLimit,
  inactive,
  modules,
} from "./ScanOptions";
import {
  useActions,
  menuKey,
  fileActions,
  localTitle,
  type FileMenu,
} from "./Actions";
import { FileSummary } from "./FileSummary";
import {
  useInstallers,
  checkable,
  verified,
  isArchive,
  isDownload,
  compareItems,
  recentCutoff,
  fileDate,
  sourceName,
} from "./fileFacts";
import { ArrowUp, ArrowDown } from "./Glyphs";
import { CleanupGroups, aiCache, logs } from "./CleanupGroups";
import {
  PrivacyTabs,
  PrivacyPanel,
  privacyTabs,
  type PrivacyTab,
} from "./Privacy";
import { MonitorSettings } from "./MonitorSettings";
import { useMonitor, useSamples } from "./monitoring";
import { assess } from "./assessment";
import { healthStatus } from "./signalText";
import Assistant, {
  AdvicePreference,
  aiKey,
  type AdviceTab,
} from "./Assistant";
import Monthly from "./Monthly";
import { TrayWidget, Health, type Hardware, WidgetPreview } from "./Monitor";
import { HistoryPrefs } from "./Growth";
import { FolderGlyph, StoragePaint } from "./StorageArt";
import { CarePlan, Explain, scopeLabel } from "./Care";
import { candidates, usePlanDraft } from "./plan";
import { usePackages, PackageScreen, usePackageAlerts } from "./Packages";
import { ResourceScreen, type Diagnostic } from "./Resources";
import { groupFor } from "./api";
import {
  ListChecks,
  Gamepad2,
  Images,
  PackageSearch,
  Server,
  BrainCircuit,
  ArchiveX,
} from "./Glyphs";
import {
  Look,
  useLook,
  Similar,
  type Comparison,
  clearLimits,
  allowedBy,
  FileFilters,
  InspectButton,
} from "./Media";
import {
  SourcePicker,
  StorageOverview,
  Libraries,
  type Source,
} from "./Storage";
import {
  Protections,
  Protect,
  covers,
  useProtectionManager,
  CoverageButton,
  OperationResult,
} from "./Safety";
import { FileTree, ReviewTree } from "./FileTree";
import { useUpdates } from "./Updates";
import {
  ActivityRow,
  ActivityReport,
  Diagnostics,
  useMeasurements,
} from "./ActivityView";
import {
  useActivity,
  useCloudReceipts,
  fileResults,
  operationStats,
  cloudDetail,
  retentionDays,
} from "./activity";
import { tr, locale, useLanguage, historyTitle } from "./i18n";
import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Motion,
  Languages,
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
  Trash2,
  ArrowLeft,
  Check,
  Copy,
  File,
  FileArchive,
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
  Pin,
  Thermometer,
  Network,
  NotebookTabs,
  FileClock,
  Bell,
  PackageMinus,
  type Glyph,
} from "./Glyphs";
import {
  call,
  canRelease,
  releaseBytes,
  category,
  date,
  kinds,
  preview,
  size,
  sum,
  type Info,
  type Item,
  type Report,
  type RemovalResult,
  type Outcome,
} from "./api";
import { MonitorArt, Gem, paint } from "./Scene";
import { useTheme, themes } from "./theme";
import { PalettePicker } from "./PalettePicker";
import { Select, ScrollBox, ListEnd } from "./Controls";
import {
  Applications,
  Components,
  UsageSettings,
  type CatalogView,
} from "./Software";
import { useObservations } from "./appCenter";
import { Uninstall } from "./Uninstall";
import { type Product } from "./api";
import { PersonalLens } from "./Lens";
import "./style.css";
import "./controls.css";
import "./surfaces.css";
import {
  DiskView,
  Remnants,
  Performance,
  PerformanceTabs,
  type DiskPage,
  type Mode,
} from "./Workspace";
import { GlyphLibrary, Mail, Volume2 } from "./Glyphs";
import "./materials.css";
import "./motion.css";
import "./palettes.css";
import { useMotion, origin, revealResult, useScanArrival } from "./motion";
import { NavigationItem } from "./Navigation";
import { jobs } from "./jobs";
import { CleanupStage, runBatch, type BatchView } from "./WorkStage";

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
function Count({ value, motion }: { value: string; motion: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    if (!motion || !/^\d+$/.test(value)) {
      ref.current.textContent = value;
      return;
    }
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
function labels() {
  const pages: Record<string, [string, Glyph, string]> = {
    smart: [tr("Умная проверка"), ScanSearch, "#4ba7ff"],
    clean: [tr("Очистка"), BrushCleaning, "#2fd5ed"],
    privacy: [tr("Приватность"), LockKeyhole, "#a97bff"],
    speed: [tr("Быстродействие"), Gauge, "#fb8759"],
    apps: [tr("Приложения"), Blocks, "#f46caa"],
    files: [tr("Мои файлы"), FolderOpen, "#f8b937"],
    space: [tr("Анализ диска"), ChartPie, "#48d7ae"],
    cloud: [tr("Облако"), Cloud, "#1dafff"],
    tools: [tr("Мои инструменты"), Wrench, "#879cfc"],
    assistant: [tr("Помощник"), Lightbulb, "#1dafff"],
    vault: [tr("Файлы из прошлых версий"), ArchiveRestore, "#91a7ca"],
    settings: [tr("Настройки"), Settings, "#91a7ca"],
    history: [tr("История"), History, "#91a7ca"],
  };
  const names: Record<string, string> = {
    ...kinds,
    mail: tr("Вложения почты"),
    bins: tr("Корзина Windows"),
    all: tr("Все файлы"),
    aiFiles: tr("Кэш ИИ"),
    journals: tr("Журналы и сбои"),
    caches: tr("Кэш программ"),
    duplicates: tr("Дубликаты"),
    large: tr("Большие"),
    old: tr("Давние"),
    installers: tr("Установщики"),
    lost: tr("Потеряшки"),
    photos: tr("Похожие"),
    ...Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, v[0]])),
  };
  const msg: Record<string, string> = {
    release: tr("Только в облаке"),
    delete: tr("Удалить навсегда"),
    purge: tr("Удалить навсегда"),
    restore: tr("Восстановить"),
  };
  const details: Record<string, [string, [Glyph, string][]]> = {
    cloud: [
      tr(
        "Проверьте папку синхронизации и узнайте, что занимает место на этом ПК.",
      ),
      [
        [Cloud, "OneDrive, Google Drive, Dropbox, iCloud"],
        [HardDrive, tr("Размер локальных копий")],
        [FolderOpen, tr("Карта облачных папок")],
      ],
    ],
    smart: [
      tr("Всё для быстрой работы Windows."),
      [
        [ScanSearch, tr("Поиск лишних файлов")],
        [Settings, tr("Проверка системы")],
        [Copy, tr("Поиск дубликатов")],
      ],
    ],
    clean: [
      tr("Освободите место на диске."),
      [
        [File, tr("Временные файлы")],
        [FileText, tr("Отчёты о сбоях")],
        [Layers, tr("Кэш DirectX")],
      ],
    ],
    privacy: [
      tr(
        "Проверьте кэш браузеров. Пароли, история и cookies останутся на месте.",
      ),
      [
        [LockKeyhole, tr("Chrome и Brave")],
        [Monitor, "Microsoft Edge"],
        [Wind, "Firefox"],
      ],
    ],
    files: [
      tr("Разберите файлы в личных папках."),
      [
        [Copy, tr("Точные дубликаты")],
        [HardDrive, tr("Файлы от 100 МБ")],
        [Clock3, tr("Без изменений более 180 дней")],
      ],
    ],
  };
  return { pages, names, msg, details };
}
const Gmail = React.lazy(() => import("./Mail"));
const AccountPage = React.lazy(() => import("./Online"));
function App() {
  const language = useLanguage();
  const { pages, names, msg, details } = labels();
  const theme = useTheme();
  const quickLook = useLook();
  const menu = useActions();
  const [single, direct] = useState<string>();
  const [limits, setLimits] = useState(clearLimits);
  const [kept, chooseCopy] = useState<Record<number, string>>({});
  const pinnedByUser = useRef<Record<number, string>>({});
  const [strategy, setStrategy] = useState("custom");
  const [cloudFilter, setCloudFilter] = useState("local");
  const [cloudSlice, sliceCloud] = useState("all");
  const [online, connect] = useState(false),
    [historyScope, filterHistory] = useState("all");
  const [fileSource, setFileSource] = useState<Source>();

  const [plan, showPlan] = useState(false);
  const [include, addTask] = useState(new Set<string>());
  const [insights, showFiles] = useState(false);
  const [lostTotal, totalLost] = useState<{ files: number; bytes: number }>();
  const [setupMode, setupView] = useState("checked"),
    [downloadFrom, sourceFilter] = useState("all");
  const [recent, recentOnly] = useState("all"),
    [groupOrder, groupBy] = useState("savings");
  const [ascending, direction] = useState(false);
  const [series, setSeries] = useState<Comparison>();
  const [quick, setQuick] = useState(() => read("quick", false));
  const profileKey = quick ? "quick" : "full";
  const [blocked, block] = useState<Record<string, string[]>>(() =>
    read("blockedSources", {}),
  );
  const [config, configure] = useState(false);
  const [replaceScan, askScan] = useState<() => void>();
  const [checkUpdates, autoCheck] = useState(() =>
    read("winget-" + profileKey, read("winget", false)),
  );
  function toggleQuick() {
    save("quick", !quick);
    setQuick(!quick);
    autoCheck(
      read("winget-" + (quick ? "full" : "quick"), read("winget", false)),
    );
  }
  function changeWinget(enable: boolean) {
    save("winget-" + profileKey, enable);
    autoCheck(enable);
  }

  const [permissionGroup, choosePermission] = useState("camera");
  const [privacyTab, changePrivacy] = useState<PrivacyTab>("cache");
  const [profile, filterProfile] = useState("all");
  const [diagnostic, setDiagnostic] = useState<Diagnostic>();
  const [selectedBin, binSource] = useState<string>();
  const [toolSource, returnToTool] = useState<{
    id: string;
    query: string;
    top: number;
  }>();
  const [fileShortcut, shortcut] = useState("");
  const [systemError, infoError] = useState("");
  const [updateSource, chooseUpdates] =
    useState<import("./SystemUpdates").UpdateKind>();
  const [storeQuery, matchStore] = useState("");
  const [appTab, setAppTab] = useState("installed");
  const [cloudOrigin, linkCloud] = useState("");
  const [sourceToRead, readCloud] = useState<CloudAccount>();
  const [fromDisk, returnToDisk] = useState(false);
  const [mapView, setMapView] = useState(false);
  const [disk, setDisk] = useState<DiskPage>();
  const [initialSource, setInitialSource] = useState<Source>();
  const [period, choosePeriod] = useState("all");
  const [widget, previewWidget] = useState(false);
  const [scanRequest, requestScan] = useState(false);
  const [monthly, showMonth] = useState(false),
    [adviceTab, showAdvice] = useState<AdviceTab>("tips"),
    [ai, enableAI] = useState(() => read(aiKey, false));
  const [adviceSource, returnToAdvice] = useState(false),
    [brokenOnly, filterBroken] = useState(false),
    [packageId, focusPackage] = useState("");
  const [analyzed, markScan] = useState(0),
    [sysTime, checkedSystem] = useState(0),
    [hardware, readHardware] = useState<Hardware>();
  const [mode, setMode] = useState<Mode>("overview");
  const [processId, focusProcess] = useState("");
  const [openPower, wantPower] = useState(false);
  function manage(tab: Mode) {
    go("speed");
    setMode(tab);
  }
  const clearProgress = () => setProgress([0, ""]);
  const [owner, setOwner] = useState("");
  const [fromApps, setFromApps] = useState<CatalogView>();
  const [catalogView, resumeCatalog] = useState<CatalogView>();
  const [revision, invalidate] = useState(0);
  const [uninstall, setUninstall] = useState<Product>();
  const [favs, setFavs] = useState<string[]>(() =>
    read("favorites", ["dns", "startup", "task"]),
  );
  const [storageOverview, storageDetails] = useState<typeof toolSource>();
  const [darken, cleanScreens] = useState(false);
  const [support, help] = useState<"guide" | "feedback" | "failure">();
  const [preferences, showPreferences] = useState(false);
  const [settingsDestination, destination] = useState<Destination>("all");
  const [sounds, setSounds] = useState(() => read("cmw.sound", false));
  const focusBeforeSettings = useRef<HTMLElement | null>(null);
  function signal(failed = false) {
    if (sounds) void call("feedback_sound", { failed }).catch(() => {});
  }
  const [page, setPage] = useState("smart"),
    [rawReport, setReport] = useState<Report>(),
    [scope, setScope] = useState(""),
    [home, setHome] = useState(true);
  useEffect(() => {
    if (!rawReport) jobs.clearReviews();
  }, [rawReport]);
  const visiblePage = preferences ? "settings" : page;
  const [sys, setSys] = useState<Info>(),
    [refresh, setRefresh] = useState(false),
    [scanOwner, ownScan] = useState<string>(),
    [busy, setBusy] = useState(false);
  const scanning = !!scanOwner && scanOwner === page;
  const scanLock = useRef(false);
  const activeJob = useRef<ReturnType<typeof jobs.begin> | undefined>(
    undefined,
  );
  const [fraction, scanFraction] = useState<number>();
  const currentPage = useRef(page);
  const pendingSummary = useRef(false);
  React.useLayoutEffect(() => {
    currentPage.current = page;
  }, [page]);
  const [overview, setOverview] = useState(false);
  const [progress, setProgress] = useState<[number, string]>([0, "temp"]),
    [vault, setVault] = useState<Item[]>([]);
  const draft = usePlanDraft();
  const { selected, select } = draft;
  const [filter, setFilter] = useState("all"),
    [query, setQuery] = useState(""),
    [limit, setLimit] = useState(100);
  const [sort, setSort] = useState("size"),
    [dialog, confirm] = useState(""),
    [toast, setToast] = useState("");
  const [days, setDays] = useState(() => read("days", 7)),
    [motionEnabled, setMotion] = useState(() => read("motion", true));
  const motion = useMotion(motionEnabled);
  const rememberScanArt = useScanArrival(page, scanning, motion);
  // Keep the original monitor and text alive briefly while the first
  // panels take their place. There is only one actionable scan button.
  const [leavingHome, leaveHome] = useState(false);
  useEffect(() => {
    if (!leavingHome) return;
    if (!motion || !scanning || page !== "smart") {
      leaveHome(false);
      return;
    }
    const timer = window.setTimeout(() => leaveHome(false), 825);
    return () => window.clearTimeout(timer);
  }, [leavingHome, scanning, page, motion]);
  const expanded = useRef<ReturnType<typeof origin> | undefined>(undefined);
  function openResult(key: string, change: () => void) {
    const from = origin(key);
    expanded.current = from;
    revealResult(from, false, motion, change);
  }
  const usage = useObservations(sys?.apps);
  const activity = useActivity();
  const measurements = useMeasurements();
  const { log, record } = activity;
  const logOnline: import("./Online").LogRemote = (
    source,
    title,
    detail,
    rows,
    facts,
  ) => record(title, detail, 0, 0, rows, undefined, undefined, source, facts);
  const receipts = useCloudReceipts(
    activity.revise,
    setReport,
    (detail, source) => {
      setDisk(undefined);
      if (
        page === "cloud" &&
        !online &&
        !preferences &&
        rawReport?.sync?.id === source.id
      )
        setToast(detail);
    },
  );
  const receipt = receipts.forAccount(rawReport?.sync?.id);
  const last = log.find((e) => historyTitle(e.title) === names.smart);
  const modal = useRef<HTMLDialogElement>(null);
  const notify = (x: unknown) => setToast(String(x));
  const systemUi = useSystemUI((s) => {
    go("space");
    setDisk(undefined);
    setInitialSource(s);
  }, notify);
  const updates = useUpdates(notify);
  const guard = useProtectionManager(notify);
  const packages = usePackages(guard.rules);
  const packageAlerts = usePackageAlerts(guard.rules, (n) => {
    const message = tr("Новые версии программ") + " " + n;
    notify(message);
    record(
      tr("Обновления WinGet"),
      message,
      0,
      0,
      [],
      undefined,
      undefined,
      undefined,
      { code: "scan" },
    );
  });
  const monitor = useMonitor(last?.t ?? 0, route, notify);
  const readings = useSamples(
    !preferences &&
      (page === "assistant" ||
        page === "history" ||
        (page === "speed" && mode === "health")),
  );
  function adviceEnabled(enabled: boolean) {
    void call("advice_enable", { enabled })
      .then(() => {
        save(aiKey, enabled);
        enableAI(enabled);
      })
      .catch(notify);
  }
  useEffect(() => {
    if (ai) adviceEnabled(true);
  }, []);
  function recommendation(target: string) {
    if (target === "settings") {
      go("settings");
      return;
    }
    if (target === "history") go("history");
    else if (target === "duplicates") shortcutAction(target);
    else if (target === "broken") {
      manage("startup");
      filterBroken(true);
    } else if (target.startsWith("package/")) {
      shortcutAction("packages");
      focusPackage(target.slice(8));
    } else route(target);
    returnToAdvice(true);
  }
  function route(target: string) {
    previewWidget(false);
    if (
      scanOwner ||
      busy ||
      document.querySelector("dialog[open]:not(.widgetPreview)")
    ) {
      notify(tr("Дождитесь завершения операции"));
      if (target === "scan" && !preview)
        void call("monitor_open", { target: "current" }).catch(notify);
      return;
    }
    if (target === "widget") {
      previewWidget(true);
      return;
    }
    if (target === "scan" || target === "summary") {
      if (target === "scan" && draft.dirty && !preview)
        void call("monitor_open", { target: "current" }).catch(notify);
      go("smart");
      if (target === "summary") {
        setHome(!(rawReport && scope === "smart"));
        setOverview(true);
      } else requestScan(true);
      return;
    }
    if (target === "settings" || target === "monitor") {
      go("settings");
      destination("monitor");
      return;
    }
    if (target === "quit") {
      void call("monitor_quit").catch(notify);
      return;
    }
    if (/^(volume|bins|large)\//.test(target)) {
      const [action, id] = target.split("/");
      void call<Source[]>("storage_sources")
        .then((sources) => {
          const source = sources.find((s) => !s.folder && s.id === id);
          if (!source) {
            notify(
              tr(
                "Диск или папка недоступны. Подключите устройство и повторите проверку.",
              ),
            );
            return;
          }
          if (action === "bins") {
            shortcutAction("bins");
            binSource(source.id);
          } else if (action === "large") {
            go("files");
            setFileSource(source);
            shortcut("large");
          } else {
            go("space");
            setDisk(undefined);
            setInitialSource(source);
          }
        })
        .catch(notify);
      return;
    }
    if (target === "health" || target === "startup") manage(target);
    else if (target.startsWith("process/")) {
      manage("task");
      focusProcess(target.slice(8));
    } else if (target === "power") {
      manage("health");
      wantPower(true);
    } else if (target === "bins") shortcutAction("bins");
    else if (target === "tasks") manage("task");
    else if (target === "leftovers") shortcutAction("lost");
    else if (target.startsWith("leftovers/")) {
      shortcutAction("lost");
      setOwner(target.slice("leftovers/".length));
    } else if (["settings", "space", "clean", "smart"].includes(target))
      go(target);
  }
  useEffect(() => {
    if (preview) {
      const target = new URLSearchParams(location.search).get("screen");
      if (target) route(target);
    }
  }, []);
  const [onlySelected, viewSelected] = useState(false);
  const [cleaning, showCleaning] = useState<BatchView>();
  const [outcome, setOutcome] = useState<{
    outcome: Outcome;
    entries: Item[];
  }>();
  const report = React.useMemo(
    () =>
      !rawReport || !guard.rules.length
        ? rawReport
        : {
            ...rawReport,
            files: rawReport.files.filter(
              (f) => !covers(guard.rules, f.path, false, category(f)),
            ),
          },
    [rawReport, guard.rules],
  );
  useEffect(() => {
    if (guard.rules.length) {
      const ids = new Set(
        (report?.files || [])
          .filter((f) => !covers(guard.rules, f.path, false, category(f)))
          .map((f) => f.id),
      );
      select((prev) => new Set([...prev].filter((id) => ids.has(id))));
    }
  }, [guard.rules]);
  async function info() {
    setRefresh(true);
    try {
      setSys(
        await call<Info>("system_info", { observe: monitor.opts.observe }),
      );
      checkedSystem(Date.now());
      infoError("");
    } catch (e) {
      infoError(String(e));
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
    type Sample = [number, string, number?, number?];
    const receive = ([checked, kind, part, total]: Sample) => {
      setProgress([checked, kind]);
      if (activeJob.current && total && part != null && part > 0) {
        activeJob.current.progress(part, total);
        scanFraction((prev) => Math.max(prev ?? 0, Math.min(part / total, 1)));
      }
    };
    if (preview) {
      const sample = (e: Event) => receive((e as CustomEvent<Sample>).detail);
      window.addEventListener("sample", sample);
      return () => window.removeEventListener("sample", sample);
    }
    const un = listen<Sample>("progress", (e) => receive(e.payload));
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
    else {
      modal.current?.close();
      direct(undefined);
    }
  }, [dialog]);
  function reset() {
    filterProfile("all");
    setCloudFilter("local");
    sliceCloud("all");
    setLimits(clearLimits);
    viewSelected(false);
    if (inVault) select(new Set());
    setQuery("");
    setFilter("all");
    setLimit(100);
    setSort("size");
    direction(false);
    sourceFilter("all");
    recentOnly("all");
    setupView("checked");
  }
  function go(k: string) {
    if (busy) return;
    setToast("");
    if (k === "settings") {
      if (!preferences)
        focusBeforeSettings.current = document.activeElement as HTMLElement;
      destination("all");
      showPreferences(true);
      return;
    }
    if (preferences) {
      showPreferences(false);
      if (k === page) return;
    }
    returnToTool(undefined);
    reset();
    setPage(k);
    focusPackage("");
    filterBroken(false);
    focusProcess("");
    wantPower(false);
    connect(false);
    if (k === "cloud" && report?.sync?.release === false) setCloudFilter("all");
    changePrivacy("cache");
    choosePermission("camera");
    setInitialSource(undefined);
    setDiagnostic(undefined);
    binSource(undefined);
    shortcut("");
    setAppTab("installed");
    chooseUpdates(undefined);
    matchStore("");
    setOwner("");
    returnToDisk(false);
    linkCloud("");
    readCloud(undefined);
    setFromApps(undefined);
    resumeCatalog(undefined);
    setMapView(false);
    setMode("overview");
    const resume =
      k === "smart" && pendingSummary.current && scope === "smart" && !!report;
    if (resume) pendingSummary.current = false;
    setHome(k === "smart" && !resume);
    setOverview(resume);
    if (k === "vault") {
      select(new Set());
      loadVault();
    }
    if (["apps", "speed", "assistant"].includes(k)) info();
  }
  async function scan(
    showMap = false,
    location: Source | null | undefined = fileSource,
    previous?: number,
    replace = false,
    cloudId?: string,
  ) {
    if (scanLock.current || busy) {
      notify(tr("Дождитесь завершения операции"));
      return;
    }
    if (
      !replace &&
      report &&
      (scope === "cloud" ? selected.size > 0 : draft.dirty)
    ) {
      askScan(() => () => {
        askScan(undefined);
        void scan(showMap, location, previous, true, cloudId);
      });
      return;
    }
    const module = previous ? scope : page;
    const age = previous ? (report?.days ?? days) : days;
    if (previous && plan) showPlan(false);
    const disabled =
      module === "smart"
        ? previous
          ? (report?.disabled ?? [])
          : (blocked[profileKey] ?? [])
        : [];
    const start = performance.now();
    scanLock.current = true;
    leaveHome(
      !!(
        motion &&
        page === "smart" &&
        !previous &&
        document.querySelector(".welcome .computer") &&
        !document.hidden
      ),
    );
    ownScan(page);
    expanded.current = undefined;
    const task = jobs.begin([page]);
    activeJob.current = task;
    scanFraction(undefined);
    setProgress([0, ""]);
    setToast("");
    if (page === "smart") {
      if (!disabled.includes("speed")) void info();
      if (!previous && checkUpdates && !disabled.includes("apps"))
        void packages.scan();
    }
    try {
      const result = await call<Report>("analyze", {
        days: age,
        scope: module,
        ...(preview ? { checkUpdates } : {}),
        quick: module === "smart" && (previous ? report?.quick : quick),
        disabled,
        previous,
        target:
          module === "files"
            ? location?.id
            : module === "cloud"
              ? (cloudId ?? report?.sync?.id)
              : null,
      });
      const foreground = currentPage.current === page;
      if (foreground) {
        rememberScanArt();
        reset();
      }
      if (foreground && page === "cloud" && result.sync && !result.sync.release)
        setCloudFilter("all");
      draft.reset();
      chooseCopy({});
      pinnedByUser.current = {};
      setStrategy("custom");
      if (module === "files" || module === "smart")
        setFileSource(result.source ?? undefined);
      if (module === "smart")
        addTask(
          new Set(
            ["clean", "privacy"].filter(
              (k) => candidates(result.files, k).length > 0,
            ),
          ),
        );
      if (foreground && page === "files" && fileShortcut) {
        setFilter(fileShortcut);
        shortcut("");
      }
      pendingSummary.current = module === "smart" && !foreground;
      if (foreground) setOverview(page === "smart");
      totalLost(undefined);
      setSeries(undefined);
      setReport({ ...result, days: age });
      markScan(Date.now());
      signal();
      if (foreground) setMapView(showMap);
      setScope(module);
      if (foreground) setHome(false);
      jobs.clearReviews();
      if (module === "smart") {
        // A combined review belongs to Smart Scan. Separate operations
        // get their own checkmarks only after they actually run.
        jobs.set(
          modules.filter((k) => !inactive(disabled, k, !!result.quick)),
          "clear",
        );
      }
      task.finish("ready");
      record(
        names[module],
        result.checked.toLocaleString(locale()) + tr(" файлов проверено"),
        0,
        0,
        result.coverage?.map((r) => ({
          kind: r.kind,
          status: r.status,
          bytes: 0,
        })),
        undefined,
        undefined,
        undefined,
        {
          code: module === "smart" ? "smart" : "scan",
          elapsed: performance.now() - start,
        },
      );
    } catch (e) {
      task.finish("clear");
      if (!String(e).includes(tr("Проверка остановлена"))) signal(true);
      notify(e);
    } finally {
      scanLock.current = false;
      activeJob.current = undefined;
      scanFraction(undefined);
      ownScan(undefined);
    }
  }
  const showFolder = (id: string) =>
    showLocation({ kind: "file", id }).catch(notify);
  async function clearDns() {
    try {
      await call("flush_dns");
      record(tr("Сеть"), tr("Кэш DNS очищен"));
      notify(tr("Кэш DNS очищен"));
    } catch (e) {
      notify(e);
    }
  }
  useEffect(() => {
    if (!scanRequest || page !== "smart" || preferences) return;
    requestScan(false);
    if (!scanOwner && !busy) void scan();
  }, [scanRequest, page, preferences]);
  const health = assess({
    sample: readings.sample,
    values: readings.values,
    issue: readings.issue,
    volumes: readings.drives,
    options: monitor.opts,
    hardware,
    recycle: report?.recycle,
    analyzed,
    now: Date.now(),
  });
  const all = report?.files || [];
  const tech = all.filter((i) => category(i) !== "files");
  const personal = React.useMemo(
    () => report?.files.filter((i) => category(i) === "files") ?? [],
    [report],
  );
  const installers = useInstallers(
    personal,
    page === "files" && (filter === "installers" || insights),
    sys?.apps,
  );
  const origins = React.useMemo(() => {
    const labels: Record<string, number> = {};
    for (const i of personal.filter(isDownload)) {
      const key = sourceName(i);
      labels[key] = (labels[key] || 0) + 1;
    }
    return labels;
  }, [personal]);
  const recentGroups = React.useMemo(() => {
    const since = recentCutoff(now());
    return new Set(
      personal
        .filter(
          (i) =>
            i.group && i.created && i.created >= since && i.created <= now(),
        )
        .map((i) => i.group),
    );
  }, [personal]);
  const inVault = page === "vault";
  const isCloud = page === "cloud";
  const cloudReadOnly = isCloud && report?.sync?.release === false;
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
    (!!report &&
      !scanOwner &&
      !(page === "files" && fileShortcut) &&
      ((scope === "smart" && !isCloud) || scope === page));
  const cloudNames: Record<string, string> = {
    local: tr("На этом ПК"),
    resident: tr("На ПК, защищён"),
    online: tr("Онлайн"),
    pinned: tr("Закреплено"),
    unknown: tr("Не подтверждено"),
    pending: tr("Синхронизация"),
    all: tr("Все файлы"),
  };
  const old = (i: Item) =>
    now() - (fileDate(i, limits.clock) ?? Infinity) >=
    Number(limits.days || 180) * 86400000;
  const matches = (i: Item, k: string) =>
    k === "all" ||
    (i.kind === k && k !== "downloads") ||
    category(i) === k ||
    (k === "aiFiles" && aiCache(i) && !logs(i)) ||
    (k === "journals" && logs(i)) ||
    (k === "caches" &&
      !aiCache(i) &&
      !logs(i) &&
      !["graphics", "temp"].includes(i.kind)) ||
    (k === "duplicates" &&
      i.group &&
      (recent === "all" || recentGroups.has(i.group))) ||
    (k === "large" && i.size >= Number(limits.min || 100) * 1024 ** 2) ||
    (k === "old" && old(i)) ||
    (k === "downloads" &&
      isDownload(i) &&
      (downloadFrom === "all" || sourceName(i) === downloadFrom)) ||
    (k === "installers" &&
      checkable(i) &&
      (setupMode === "images"
        ? isArchive(i)
        : setupMode === "other"
          ? !isArchive(i) && !verified(installers.info.get(i.id))
          : verified(installers.info.get(i.id))));
  const tabs =
    page === "files"
      ? [
          "all",
          "duplicates",
          "photos",
          "large",
          "old",
          "downloads",
          "installers",
          "lost",
        ]
      : page === "smart"
        ? ["all", "clean", "privacy", "duplicates", "large"]
        : page === "clean"
          ? ["all", "temp", "caches", "aiFiles", "journals", "graphics"]
          : ["all", ...new Set(items.map((i) => i.kind))];
  const visible = React.useMemo(() => {
    const visible = items.filter(
      (i) =>
        ((!onlySelected && !limits.selected) || selected.has(i.id)) &&
        ((page !== "files" && !isCloud) || allowedBy(i, limits)) &&
        (!isCloud ||
          cloudSlice === "all" ||
          (cloudSlice === "large" && i.size >= 100 * 1024 ** 2) ||
          (cloudSlice === "old" &&
            !!i.accessed &&
            Date.now() - i.accessed >= 180 * 86400000)) &&
        (!isCloud ||
          cloudFilter === "all" ||
          i.cloud?.status === cloudFilter) &&
        (page !== "privacy" ||
          profile === "all" ||
          scopeLabel(i) === profile) &&
        matches(i, filter) &&
        i.path.toLowerCase().includes(query.toLowerCase()),
    );
    if (!inVault)
      visible.sort((a, b) => compareItems(a, b, sort, ascending, limits.clock));
    return visible;
  }, [
    report,
    vault,
    page,
    filter,
    query,
    sort,
    locale(),
    onlySelected,
    cloudFilter,
    cloudSlice,
    profile,
    ascending,
    setupMode,
    installers.info,
    downloadFrom,
    recentGroups,
    recent,
    onlySelected || limits.selected ? selected : null,
    limits,
  ]);
  const mapReport = React.useMemo(
    () => (report && isCloud ? { ...report, files: visible } : report),
    [report, isCloud, visible],
  );
  const allPicked = items.filter((i) => selected.has(i.id));
  const picked =
    single && dialog
      ? items.filter((i) => i.id === single)
      : mapView && !isCloud
        ? allPicked
        : visible.filter((i) => selected.has(i.id));
  const hiddenCount = allPicked.length - picked.length;
  function seeSelection() {
    setMapView(false);
    setCloudFilter("local");
    sliceCloud("all");
    filterProfile("all");
    setFilter("all");
    setQuery("");
    setLimit(100);
    setLimits(clearLimits);
    viewSelected(true);
  }
  const bulk =
    page === "smart" && filter === "all"
      ? visible.filter((i) => category(i) !== "files")
      : visible;
  const remaining = new Map<number, number>();
  for (const item of all)
    if (item.group && !selected.has(item.id))
      remaining.set(item.group, (remaining.get(item.group) || 0) + 1);
  const protectedCopy = (item: Item) =>
    item.locked || (filter === "installers" && setupMode !== "checked")
      ? true
      : item.kind === "cloud"
        ? cloudReadOnly || !canRelease(item)
        : !inVault &&
          !!item.group &&
          !selected.has(item.id) &&
          (kept[item.group] === item.id ||
            (remaining.get(item.group) || 0) <= 1);
  const fileMenu: FileMenu = (e, file, group) => {
    if (inVault || busy) return;
    const picked = selected.has(file.id);
    menu.show(
      e,
      ...localTitle(file),
      fileActions(
        file,
        picked,
        protectedCopy(file),
        () => {
          if (protectedCopy(file)) return;
          direct(file.id);
          confirm(isCloud ? "release" : "delete");
        },
        () => mark([file], !picked),
        () => quickLook.open(file, group),
        () => quickLook.properties(file),
        () => showFolder(file.id),
        () => guard.ask({ path: file.path, module: category(file) }),
        notify,
      ),
    );
  };
  function keepExactly(file: Item) {
    if (!file.group) return;
    const next = { ...kept };
    if (next[file.group] === file.id) {
      delete next[file.group];
      delete pinnedByUser.current[file.group];
    } else {
      next[file.group] = file.id;
      pinnedByUser.current[file.group] = file.id;
    }
    chooseCopy(next);
    setStrategy("custom");
    select((prev) => {
      const out = new Set(prev);
      out.delete(file.id);
      return out;
    });
  }
  function keepBy(mode: string) {
    const choices = new Map<number, Item>();
    if (mode !== "custom")
      for (const item of personal) {
        if (!item.group) continue;
        const best = choices.get(item.group);
        const score = (i: Item) =>
          (mode === (i.known ?? i.kind) ? 1e20 : 0) +
          (mode === "oldest" ? -i.modified : i.modified);
        if (!best || score(item) > score(best)) choices.set(item.group, item);
      }
    const next = new Set(selected);
    const pins: Record<number, string> = {};
    for (const f of personal)
      if (f.group && pinnedByUser.current[f.group] === f.id)
        pins[f.group] = f.id;
    for (const [group, item] of choices) {
      pins[group] ??= item.id;
    }
    for (const id of Object.values(pins)) next.delete(id);
    chooseCopy(pins);
    setStrategy(mode);
    select(next);
  }
  const bulkCount =
    filter === "duplicates" && !onlySelected
      ? bulk.length -
        new Set(bulk.filter((i) => i.group).map((i) => i.group)).size
      : isCloud
        ? bulk.filter(canRelease).length
        : bulk.length;
  const allMarked =
    bulk.some((i) => selected.has(i.id)) &&
    bulk.every((i) => selected.has(i.id) || protectedCopy(i));
  const partial = !allMarked && bulk.some((i) => selected.has(i.id));

  function mark(files: Item[], value: boolean) {
    const next = new Set(selected);
    const available = new Map(remaining);
    for (const i of files) {
      if (
        value &&
        (i.locked || (filter === "installers" && setupMode !== "checked"))
      )
        continue;
      if (value && i.kind === "cloud" && (cloudReadOnly || !canRelease(i)))
        continue;
      if (value && i.group && kept[i.group] === i.id) continue;
      if (value && i.group && !inVault && !selected.has(i.id)) {
        const left = available.get(i.group) || 0;
        if (left <= 1) continue;
        available.set(i.group, left - 1);
      }
      if (value) next.add(i.id);
      else next.delete(i.id);
    }
    draft.decide(
      files.filter((i) => !value || next.has(i.id)).map((i) => i.id),
      value,
    );
  }
  async function apply() {
    const action = dialog;
    const start = performance.now();
    const chosen = new Set(picked.map((i) => i.id));
    if (!chosen.size || busy || scanOwner) return;
    confirm("");
    setBusy(true);
    const feedback =
      action === "delete" &&
      (page === "clean" || page === "privacy" || page === "smart") &&
      picked.every((i) => category(i) !== "files");
    if (feedback) showCleaning({ items: picked });
    try {
      const result = await runBatch(
        picked,
        action,
        feedback
          ? (sample) => showCleaning({ items: picked, sample })
          : undefined,
      );
      const done = new Set(result.success);
      if (feedback)
        showCleaning(
          result.failed || done.size !== picked.length
            ? undefined
            : {
                items: picked,
                files: done.size,
                removed: sum(picked.filter((i) => done.has(i.id))),
              },
        );
      if (action === "delete" && page === "smart")
        jobs.set(
          ["smart"],
          result.failed || done.size !== picked.length ? "ready" : "done",
        );
      if (done.size) setDisk(undefined);
      const detail =
        done.size +
        tr(" из ") +
        chosen.size +
        " " +
        size(sum(picked.filter((i) => done.has(i.id))));
      const deleting = action === "delete" || action === "purge";
      const pending = new Set(result.pending);
      const id = record(
        msg[action],
        detail,
        deleting ? sum(picked.filter((i) => done.has(i.id))) : 0,
        deleting ? done.size : 0,
        fileResults(picked, result),
        action === "release" ? releaseBytes(picked) : undefined,
        result.volumes,
        action === "release" && report?.sync
          ? {
              provider: report.sync.provider,
              id: report.sync.id,
              action: "local",
            }
          : undefined,
        {
          elapsed: performance.now() - start,
          code:
            action === "release"
              ? "release"
              : action === "restore"
                ? "settings"
                : page === "files"
                  ? "personal"
                  : page === "privacy"
                    ? "cache"
                    : "cleanup",
        },
      );
      if (action === "release")
        notify(cloudDetail(receipts.track(id, picked, result)));
      else if (!feedback || result.failed)
        notify(
          (action === "restore"
            ? tr("Восстановлено ")
            : tr("Удалено без корзины ")) +
            detail +
            (result.before != null && result.after != null
              ? " " +
                tr("Свободно до и после") +
                " " +
                size(result.before) +
                " → " +
                size(result.after)
              : "") +
            (result.failed
              ? tr(" Пропущено ") +
                result.failed +
                tr(
                  ". Проверьте доступ, изменения файлов и наличие другой копии.",
                )
              : tr(" Готово")),
        );
      if ((action === "delete" || action === "release") && report) {
        const files =
          action === "release"
            ? all.map((i) =>
                (pending.has(i.id) || done.has(i.id)) && i.cloud
                  ? {
                      ...i,
                      cloud: {
                        ...i.cloud,
                        status: pending.has(i.id) ? "pending" : "online",
                      },
                    }
                  : i,
              )
            : all.filter((i) => !done.has(i.id));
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
      signal(!!result.failed);
      if (result.failed) setOutcome({ outcome: result, entries: picked });
      if (single || hiddenCount || result.failed) {
        select(
          new Set(
            [...selected].filter((id) => !done.has(id) && !pending.has(id)),
          ),
        );
      } else {
        draft.reset();
        reset();
      }
      if (inVault) await loadVault();
      info();
    } catch (e) {
      showCleaning(undefined);
      notify(e);
    } finally {
      setBusy(false);
    }
  }
  const desk = preview ? null : getCurrentWindow();
  const nav = (k: string) => (
    <NavigationItem
      key={k}
      name={k}
      label={pages[k][0]}
      selected={visiblePage === k}
      disabled={busy}
      open={() => {
        if (k !== "settings") returnToAdvice(false);
        if (k === "assistant") showAdvice("tips");
        if (board && !scanning && !preferences && modules.includes(k))
          openResult(k, () => go(k));
        else {
          if (k !== "settings") expanded.current = undefined;
          go(k);
        }
      }}
    />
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
        <button aria-label={tr("Очистить поиск")} onClick={() => setQuery("")}>
          <X size={16} />
        </button>
      )}
    </label>
  );
  const title = (subtitle: string, refreshFn?: () => void, section = page) => (
    <header>
      {paint[section] && <Gem name={section} />}
      <div className="headingText">
        <h2>
          {section === "files" && known ? (
            <button
              className="openFileSummary"
              aria-label={tr("Обзор моих файлов")}
              disabled={busy}
              onClick={() => showFiles(true)}
            >
              {names[section]}
              <ChevronRight size={17} />
            </button>
          ) : section === "tools" && diagnostic ? (
            subtitle
          ) : (
            names[section]
          )}
        </h2>
        {!(section === "tools" && diagnostic) && <p>{subtitle}</p>}
      </div>
      {refreshFn &&
        report &&
        filter !== "lost" &&
        ["files", "smart", "clean", "privacy", "cloud"].includes(section) && (
          <CoverageButton report={report} section={section} />
        )}
      {section === "cloud" && known && (
        <>
          <CloudSources scan={scanCloud} current={report?.sync} />
          <button
            className="soft iconKey"
            aria-label={tr("Через интернет")}
            title={tr("Через интернет")}
            onClick={() => connect(true)}
          >
            <Cloud size={17} />
          </button>
        </>
      )}
      {section === "files" &&
        known &&
        filter !== "lost" &&
        filter !== "photos" && (
          <SourcePicker
            personal
            value={report?.source}
            change={(s) => scan(false, s ?? null)}
          />
        )}
      {section === "files" &&
        known &&
        filter !== "lost" &&
        filter !== "photos" && (
          <button
            className="soft"
            disabled={busy}
            onClick={() => setMapView(true)}
          >
            <CircleDot size={17} />
            {tr("Карта")}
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
            ? tr("Обновить")
            : tr("Проверить снова")}
        </button>
      )}
    </header>
  );
  const meter = (n: number, label: string, I: Glyph, color: string) => (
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
    I: Glyph,
    name: string,
    sub: string,
    right: React.ReactNode,
    color = "#83caff",
  ) => (
    <div className="line" key={name}>
      <I size={22} style={iconTint(color)} />
      <div className="text">
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </div>
      {right}
    </div>
  );
  function orb(kind: string, label: string, callback: () => void) {
    return (
      <div className="orbWrap">
        <button
          type="button"
          className={"orb " + kind}
          aria-label={label}
          onClick={callback}
        >
          {kind === "stop" && fraction !== undefined && (
            <svg className="scanRing" viewBox="0 0 100 100" aria-hidden="true">
              <circle
                cx="50"
                cy="50"
                r="48"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                fill="none"
                pathLength="1"
                strokeDasharray={fraction + " 1"}
              />
            </svg>
          )}
          <span>{label}</span>
        </button>
      </div>
    );
  }
  const scanCloud = (a: CloudAccount) =>
    void scan(false, null, undefined, false, a.id);
  useEffect(() => {
    if (page !== "cloud" || !sourceToRead || scanOwner) return;
    readCloud(undefined);
    if (scope === "cloud" && report?.sync?.id === sourceToRead.id) return;
    scanCloud(sourceToRead);
  }, [page, sourceToRead, scanOwner]);
  function intro(leaving = false) {
    const [description, features] = details[page];
    return (
      <div
        className={
          "welcome " + (leaving ? "leaving" : scanning ? "running" : "")
        }
        inert={leaving}
        aria-hidden={leaving || undefined}
      >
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
            <p>
              {page === "smart" && quick
                ? tr("Проверим кэш, временные файлы и дубликаты в загрузках.")
                : page === "files" && fileShortcut
                  ? names[fileShortcut]
                  : description}
            </p>
            {scanning && !leaving ? (
              <div className="localScan" role="status">
                <b>{names[progress[1]] || tr("Подготовка")}</b>
                <small>
                  {tr("Проверено файлов ")}
                  {progress[0].toLocaleString(locale())}
                </small>
                <div className="sweep" />
              </div>
            ) : (
              <ul>
                {features.map(([I, t]) => (
                  <li key={t}>
                    <I size={22} />
                    {t}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        {leaving
          ? null
          : scanning
            ? orb("stop", tr("Стоп"), () => call("stop").catch(notify))
            : scanOwner
              ? orb("review", tr("К проверке"), () => go(scanOwner))
              : orb("start", tr("Сканировать"), () => scan())}
        <div className="below">
          {(!scanOwner || leaving) &&
            (page === "smart" ? (
              <div className="fileActions">
                <button
                  className="hint"
                  onClick={() => {
                    toggleQuick();
                  }}
                >
                  <ListChecks size={15} />
                  {quick ? tr("Быстрая проверка") : tr("Полная проверка")}
                </button>
                <button className="hint" onClick={() => configure(true)}>
                  <Settings size={15} />
                  {tr("Состав проверки")}
                </button>
                {last && (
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
                    {tr("Последняя проверка ")}
                    {date(last.t)}
                  </button>
                )}
              </div>
            ) : isCloud ? (
              <div className="fileActions">
                <CloudSources scan={scanCloud} compact />
                <button className="hint" onClick={() => connect(true)}>
                  {tr("Через интернет")}
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : page === "privacy" ? (
              <button className="hint" onClick={() => changePrivacy("access")}>
                {tr("Управление приватностью")}
                <ChevronRight size={16} />
              </button>
            ) : page === "files" ? (
              <div className="fileActions">
                <SourcePicker
                  personal
                  compact
                  value={fileSource}
                  change={setFileSource}
                />
                <button className="hint" onClick={() => scan(true)}>
                  <CircleDot size={16} />
                  {tr("Карта файлов")}
                </button>
                <button className="hint" onClick={() => setFilter("lost")}>
                  {tr("Найти потеряшки")}
                  <ChevronRight size={16} />
                </button>
              </div>
            ) : null)}
        </div>
      </div>
    );
  }
  function dashboard() {
    const source = progress[1];
    const currentKind =
      !source && refresh && !preview
        ? "speed"
        : !source && packages.checking && !preview
          ? "apps"
          : source === "speed" || source === "apps"
            ? source
            : groupFor(source);
    const captions: Record<string, string> = {
      clean: tr("Ищем лишние файлы"),
      privacy: tr("Проверяем браузеры"),
      speed: tr("Проверяем автозагрузку"),
      apps: tr("Ищем обновления"),
      files: source === "hash" ? tr("Сравниваем файлы") : tr("Проверяем папки"),
    };
    const checked = scanning ? progress[0] : report?.checked || 0;
    const sections = modules;
    const duplicateCount =
      personal.filter((i) => i.group).length -
      new Set(personal.filter((i) => i.group).map((i) => i.group)).size;
    const plurals = new Intl.PluralRules(locale());
    const plural = plurals.select(duplicateCount);
    const broken = plurals.select(sys?.broken?.length ?? 0);
    const updates = plurals.select(packages.list?.packages.length ?? 0);
    const values: Record<string, [string, string]> = {
      clean: [size(sum(candidates(tech, "clean"))), tr("временных данных")],
      privacy: [size(sum(candidates(tech, "privacy"))), tr("кэша браузеров")],
      speed: [
        sys && !systemError ? String(sys.broken?.length ?? 0) : "—",
        sys && !systemError
          ? broken === "one"
            ? tr("ошибка запуска")
            : broken === "few"
              ? tr("ошибки запуска")
              : tr("ошибок запуска")
          : tr("не проверялось"),
      ],
      apps: [
        packages.list ? String(packages.list.packages.length) : "—",
        packages.list
          ? updates === "one"
            ? tr("обновление")
            : updates === "few"
              ? tr("обновления")
              : tr("обновлений")
          : packages.error
            ? tr("WinGet недоступен")
            : tr("не проверялось"),
      ],
      files: [
        String(duplicateCount),
        plural === "one"
          ? tr("лишняя копия")
          : plural === "few"
            ? tr("лишние копии")
            : tr("лишних копий"),
      ],
    };
    const off = (k: string) =>
      inactive(
        scanning ? (blocked[profileKey] ?? []) : (report?.disabled ?? []),
        k,
        scanning ? quick : !!report?.quick,
      );
    for (const k of sections) {
      const label = scanning ? undefined : scopeState(report, k);
      if (off(k)) values[k] = ["—", tr("Отключено")];
      else if (label)
        values[k] = [
          label === tr("Нет доступа") || label === tr("Нет данных")
            ? "—"
            : values[k][0],
          label,
        ];
    }
    const reading = (k: string) =>
      (k === "speed" && refresh) || (k === "apps" && packages.checking);
    const phase = scanning
      ? !off(currentKind)
        ? currentKind
        : sections.find((s) => !off(s))
      : undefined;
    const state = (k: string) => {
      if (off(k)) return "ready";
      if (k === phase) return "working";
      // Windows can check startup and packages in parallel. The offline
      // walkthrough has serial stages, even if its fixture is already loaded.
      if (reading(k) && (!preview || !scanning)) return "reading";
      if (!scanning) return "ready";
      if (k === "apps" && !checkUpdates) return "ready";
      if (!preview && (k === "apps" || k === "speed")) return "ready";
      if (!source || source === "mail" || source === "bins")
        return !source ? "waiting" : "checked";
      return sections.indexOf(k) < sections.indexOf(phase ?? "")
        ? k === "speed" || k === "apps"
          ? "ready"
          : "checked"
        : "waiting";
    };
    return (
      <div className={"care " + (scanning ? "checking" : "complete")}>
        <h2 aria-live="polite">
          {scanning
            ? tr("Проверяем компьютер…")
            : report?.limited
              ? tr("Проверка приостановлена")
              : tr("Проверка завершена")}
        </h2>
        <small
          role={scanning ? "progressbar" : "status"}
          aria-label={scanning ? tr("Умная проверка") : undefined}
          aria-valuetext={
            scanning
              ? (names[progress[1]] || tr("Подготовка")) +
                " " +
                tr("Проверено файлов ") +
                checked.toLocaleString(locale())
              : undefined
          }
        >
          {!scanning && report?.quick ? tr("Быстрая проверка") + " " : ""}
          {tr("Проверено файлов ")}
          <b className="quantity">{checked.toLocaleString(locale())}</b>
          {!scanning && report?.limited ? tr(" Достигнут лимит") : ""}
          {!scanning && report?.skipped
            ? tr(" Недоступно ") + report.skipped
            : ""}
        </small>
        <div className="board" data-active={phase}>
          {sections.map((k, i) => {
            const mode = state(k);
            return (
              <div
                role="group"
                aria-label={names[k]}
                key={k}
                data-section={k}
                className={"module " + mode}
                style={
                  { "--tint": paint[k][1], "--i": i } as React.CSSProperties
                }
              >
                <button
                  className="moduleOpen"
                  aria-label={tr("Обзор") + " " + names[k]}
                  disabled={scanning}
                  onClick={() => {
                    if (off(k)) {
                      configure(true);
                      return;
                    }
                    openResult(k, () => {
                      go(k);
                      if (k === "files" && duplicateCount)
                        setFilter("duplicates");
                      if (k === "apps") setAppTab("packages");
                      if (k === "speed" && sys?.broken?.length)
                        setMode("startup");
                    });
                  }}
                />
                <Gem name={k} card />
                <span
                  className="moduleTitle"
                  key={mode === "working" ? "working" : "label"}
                >
                  {!scanning && (
                    <input
                      className="planCheck"
                      type="checkbox"
                      checked={include.has(k) && !off(k)}
                      disabled={
                        off(k) ||
                        (k === "files"
                          ? !duplicateCount
                          : ["clean", "privacy"].includes(k)
                            ? !candidates(tech, k).length
                            : false)
                      }
                      aria-label={tr("Добавить в план ") + names[k]}
                      onChange={(e) => {
                        const next = new Set(include);
                        if (e.target.checked) next.add(k);
                        else next.delete(k);
                        addTask(next);
                      }}
                    />
                  )}
                  {mode === "working" ? captions[k] : names[k]}
                </span>
                <div className="reading" key={"state-" + mode}>
                  <strong>
                    {mode === "ready" ? (
                      <Count value={values[k][0]} motion={motion} />
                    ) : mode === "checked" ? (
                      <Check size={22} />
                    ) : mode === "reading" ? (
                      tr("Проверяем…")
                    ) : mode === "working" ? (
                      names[source] || tr("Подготовка")
                    ) : null}
                  </strong>
                  <span>
                    {mode === "ready"
                      ? values[k][1]
                      : mode === "checked"
                        ? tr("Проверено")
                        : mode === "waiting"
                          ? tr("Ожидает проверки")
                          : mode === "working"
                            ? ""
                            : tr("Идёт проверка")}
                  </span>
                </div>
                {!scanning && (
                  <span className="inspect">
                    {off(k) ? tr("Настроить") : tr("Обзор")}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        {!scanning && report && (
          <ScanLimit
            report={report}
            more={() => scan(false, null, report.limit ?? report.files.length)}
          />
        )}
        {!scanning &&
          report &&
          !report.limited &&
          (report.recycle != null || report.attachments != null) && (
            <div className="supplements">
              {report.recycle != null && (
                <button className="link" onClick={() => shortcutAction("bins")}>
                  <span>{tr("Корзина Windows")}</span>
                  <b>{size(report.recycle)}</b>
                </button>
              )}
              {report.attachments != null && (
                <button className="link" onClick={() => shortcutAction("mail")}>
                  <span>{tr("Вложения почты")}</span>
                  <b>
                    {report.partial_mail && report.attachments === 0
                      ? "—"
                      : size(report.attachments)}
                  </b>
                </button>
              )}
            </div>
          )}
        {!scanning && report && (
          <div className="planActions">
            <CoverageButton report={report} />
            <button
              className="soft accent"
              disabled={busy || !include.size}
              onClick={() => showPlan(true)}
            >
              {tr("План действий")}{" "}
              {include.size > 0 && (
                <span className="quantity">{include.size}</span>
              )}
            </button>
          </div>
        )}
        {scanning
          ? orb("stop", tr("Стоп"), () => call("stop").catch(notify))
          : orb("review", tr("Смотреть"), () =>
              openResult("smart", () => {
                reset();
                setOverview(false);
              }),
            )}
      </div>
    );
  }
  function fileRow(i: Item) {
    const I = fileGlyph(i.path, i.kind === "logs" ? FileText : File);
    return (
      <div
        className={"line file" + (protectedCopy(i) ? " kept" : "")}
        key={i.id}
        tabIndex={inVault ? undefined : 0}
        onContextMenu={(e) => fileMenu(e, i)}
        onKeyDown={(e) => {
          if (menuKey(e)) fileMenu(e, i);
          if (!inVault && e.key === " " && e.target === e.currentTarget) {
            e.preventDefault();
            quickLook.open(i);
          }
        }}
        title={
          i.locked
            ? tr("Закройте программу и повторите проверку.")
            : i.cloud
              ? cloudNames[i.cloud.status]
              : protectedCopy(i)
                ? tr("Эта копия останется")
                : undefined
        }
      >
        <label>
          {!cloudReadOnly && (
            <input
              type="checkbox"
              disabled={busy || protectedCopy(i)}
              aria-label={i.path}
              checked={selected.has(i.id)}
              onChange={(e) => mark([i], e.target.checked)}
            />
          )}
          <I size={20} />
          <div className="text">
            <b>{filename(i)}</b>
            <small title={i.path}>{i.path}</small>
          </div>
        </label>
        {(page !== "clean" || i.locked) && (
          <small className={i.cloud ? "fileStatus cloudStatus" : "fileStatus"}>
            {i.locked
              ? tr("Занято")
              : i.cloud
                ? cloudNames[i.cloud.status]
                : inVault
                  ? date(i.staged! / 1e6)
                  : i.group
                    ? (protectedCopy(i) ? tr("Останется ") : tr("Копии ")) +
                      i.group
                    : scopeLabel(i)}
          </small>
        )}
        <b
          title={
            canRelease(i)
              ? tr("На ПК ") + size(i.cloud!.local_bytes!)
              : undefined
          }
        >
          {size(i.size)}
        </b>
        {(category(i) === "files" || isCloud) && !inVault && (
          <InspectButton item={i} />
        )}
        {category(i) !== "files" && !inVault && !isCloud && (
          <Explain item={i} />
        )}
        {!inVault && <Protect path={i.path} module={category(i)} />}
        {!inVault && (
          <button
            className="plain"
            title={tr("Открыть папку")}
            onClick={() => showFolder(i.id)}
          >
            <FolderGlyph size={18} />
          </button>
        )}
      </div>
    );
  }
  function privacySection(tab: PrivacyTab) {
    if (tab !== privacyTab) setToast("");
    changePrivacy(tab);
  }
  function results() {
    if ((page === "files" || isCloud) && mapView && report)
      return (
        <>
          <header>
            <Gem name={isCloud ? "cloud" : "files"} />
            <div className="headingText">
              <h2>{isCloud ? accountName(report.sync) : tr("Мои файлы")}</h2>
              <p>
                {isCloud
                  ? tr("Логический размер файлов")
                  : report.limited
                    ? tr("Неполный результат")
                    : tr("Карта личных папок")}{" "}
                {size(sum(isCloud ? visible : personal))}
              </p>
            </div>
            {report.limited && (
              <button
                className="soft"
                disabled={busy}
                onClick={() =>
                  scan(true, report.source, report.limit ?? report.files.length)
                }
              >
                {tr("Продолжить проверку")}
              </button>
            )}
            <button className="soft" disabled={busy} onClick={() => scan(true)}>
              <RefreshCw size={16} />
              {tr("Проверить снова")}
            </button>
          </header>
          <PersonalLens
            cloud={isCloud}
            report={mapReport!}
            selection={{
              selected: isCloud ? new Set(picked.map((i) => i.id)) : selected,
              branch:
                isCloud && !cloudReadOnly
                  ? (files, on) => mark(files, on)
                  : undefined,
              toggle: (item) => mark([item], !selected.has(item.id)),
              protectedCopy,
              busy,
            }}
            notify={notify}
            show={showFolder}
            motion={motion}
            clear={() =>
              draft.decide(
                isCloud ? picked.map((i) => i.id) : [...selected],
                false,
              )
            }
            remove={() => confirm(isCloud ? "release" : "delete")}
            total={isCloud ? releaseBytes(picked) : sum(picked)}
          />
        </>
      );

    if (page === "privacy" && privacyTab !== "cache")
      return (
        <>
          {title(privacyTabs()[privacyTab])}
          <PrivacyTabs value={privacyTab} go={privacySection} />
          <PrivacyPanel
            key={privacyTab}
            tab={privacyTab}
            initial={permissionGroup}
            record={record}
            notify={notify}
          />
        </>
      );
    const sub: Record<string, string> = {
      smart:
        tr("Проверено файлов ") +
        report?.checked.toLocaleString(locale()) +
        tr(" Кэш и временные файлы ") +
        size(sum(tech)),
      clean:
        tr("Временные данные старше ") +
        (report?.days ?? days) +
        tr(" дн. ") +
        size(sum(items)),
      privacy: tr("Перед очисткой кэша закройте браузеры"),
      files:
        (report?.source ? report.source.root + "  " : tr("В личных папках ")) +
        size(sum(items)),
      cloud:
        accountName(report?.sync) +
        "  " +
        (report?.sync?.release === false
          ? tr("Только чтение")
          : tr("Доступно к освобождению") + " " + size(releaseBytes(visible))),
      vault:
        tr("Файлы занимают место до окончательного удаления ") +
        size(sum(items)),
    };
    return (
      <>
        {title(
          filter === "lost"
            ? tr("Следы программ, которые могли быть удалены")
            : sub[page],
          filter === "lost" || filter === "photos"
            ? undefined
            : inVault
              ? loadVault
              : scan,
        )}
        {filter !== "lost" &&
          !inVault &&
          report &&
          (report.limited || report.skipped > 0) && (
            <div className="warn scanNote">
              {report.limited && (
                <ScanLimit
                  report={report}
                  more={() =>
                    scan(
                      false,
                      report.source,
                      report.limit ?? report.files.length,
                    )
                  }
                />
              )}
              {report.skipped > 0 && (
                <span>
                  {tr("Недоступных объектов ")}
                  {report.skipped}
                </span>
              )}
            </div>
          )}
        {page === "files" && report?.quick && filter !== "lost" && (
          <button className="link" onClick={() => scan()}>
            {tr("Проверены только загрузки. Проверить все личные папки")}
          </button>
        )}
        {page === "privacy" && (
          <>
            <PrivacyTabs value="cache" go={privacySection} />
            <div className="tools browserProfiles">
              <Select
                label={tr("Профиль браузера")}
                options={{
                  all: tr("Все профили"),
                  ...Object.fromEntries(
                    items.map((i) => [scopeLabel(i), scopeLabel(i)]),
                  ),
                }}
                value={profile}
                change={filterProfile}
              />
              <small>
                {tr(
                  "Синхронизация профиля неизвестна. Очистка затрагивает только кэш на этом ПК.",
                )}
              </small>
            </div>
          </>
        )}
        {["smart", "clean", "privacy"].includes(page) &&
          items.some((i) => i.locked) && (
            <small className="warn">
              {tr(
                "Кэш запущенных программ защищён. Для очистки закройте их и повторите проверку.",
              )}
            </small>
          )}
        {isCloud && (
          <>
            {receipt && (
              <button
                className="link cloudReceipt"
                onClick={() =>
                  activity.open(
                    log.find((e) => e.id === receipt?.id) ?? receipt,
                  )
                }
              >
                {cloudDetail(receipt)}
                <ChevronRight size={16} />
              </button>
            )}
            <div className="tools cloudTools">
              <Select
                label={
                  report?.sync?.provider === "OneDrive"
                    ? tr("Состояние OneDrive")
                    : tr("Состояние")
                }
                options={Object.fromEntries(
                  Object.entries(cloudNames)
                    .filter(
                      ([k]) =>
                        !["pending", "resident"].includes(k) ||
                        items.some((i) => i.cloud?.status === k),
                    )
                    .map(([k, v]) => [
                      k,
                      v +
                        " " +
                        items.filter(
                          (i) => k === "all" || i.cloud?.status === k,
                        ).length,
                    ]),
                )}
                value={cloudFilter}
                change={(s) => {
                  setCloudFilter(s);
                  setLimit(100);
                  viewSelected(false);
                }}
              />
              <Select
                label={tr("Подборка облачных файлов")}
                value={cloudSlice}
                change={(k) => {
                  sliceCloud(k);
                  setLimit(100);
                  viewSelected(false);
                }}
                options={{
                  all: tr("Все размеры и даты"),
                  large: tr("От 100 МБ"),
                  old: tr("Без доступа 180 дней"),
                }}
              />
              <button
                className="soft"
                disabled={busy || !visible.length}
                onClick={() => setMapView(true)}
              >
                <CircleDot size={16} />
                {report?.sync?.provider === "OneDrive"
                  ? tr("Карта OneDrive")
                  : tr("Карта")}
              </button>
              {report?.sync && (
                <button
                  className="link"
                  onClick={() =>
                    showLocation({ kind: "cloud", id: report!.sync!.id }).catch(
                      notify,
                    )
                  }
                >
                  {tr("Открыть папку")}
                  <ChevronRight size={16} />
                </button>
              )}
            </div>
            <small>
              {cloudSlice === "old"
                ? tr(
                    "Метка доступа Windows приблизительна. Файлы без даты не попадут в выборку по давности.",
                  )
                : report?.sync?.ambiguous
                  ? tr(
                      "Папки нескольких аккаунтов пересекаются. Доступен только просмотр, локальные копии защищены.",
                    )
                  : report?.sync?.release === false
                    ? tr(
                        "Доступен просмотр имён и размеров. Статус синхронизации не позволяет освободить копии на этом ПК.",
                      )
                    : tr(
                        "Освободить можно только синхронизированные локальные копии. Закреплённые файлы и неподтверждённые статусы защищены.",
                      )}
            </small>
          </>
        )}
        {page === "clean" && (
          <small>
            {tr("Выбранные файлы удаляются навсегда после подтверждения.")}{" "}
            <button className="link" onClick={() => shortcutAction("assets")}>
              {tr("Системные данные")}
            </button>
          </small>
        )}
        {!isCloud &&
          page !== "privacy" &&
          (items.length > 0 || page === "files") && (
            <div className={page === "files" ? "tabs personalTabs" : "tabs"}>
              {tabs.length > 7 && page !== "files" ? (
                <Select
                  label={tr("Категория очистки")}
                  options={Object.fromEntries(
                    tabs.map((k) => [k, names[k] || k]),
                  )}
                  value={filter}
                  change={(k) => {
                    viewSelected(false);
                    setFilter(k);
                    setLimit(100);
                  }}
                />
              ) : (
                tabs.map((k) => (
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
                      viewSelected(false);
                      setLimits(clearLimits);
                      setFilter(k);
                      setupView("checked");
                      sourceFilter("all");
                      recentOnly("all");
                      setLimit(100);
                    }}
                  >
                    {names[k]}
                  </button>
                ))
              )}
            </div>
          )}
        {filter === "photos" && page === "files" ? (
          <Similar
            report={series}
            set={setSeries}
            files={personal}
            progress={progress}
            lock={setBusy}
            notify={notify}
            complete={(result, entries) => {
              const done = new Set(result.success);
              const bytes = sum(entries.filter((i) => done.has(i.id)));
              setReport((r) =>
                r ? { ...r, files: r.files.filter((i) => !done.has(i.id)) } : r,
              );
              select(
                (prev) => new Set([...prev].filter((id) => !done.has(id))),
              );
              if (done.size) {
                setDisk(undefined);
                void info();
              }
              const detail =
                tr("Удалено ") +
                done.size +
                " " +
                size(bytes) +
                (result.failed ? tr(" Пропущено ") + result.failed : "");
              notify(detail);
              record(
                tr("Похожие снимки"),
                detail,
                bytes,
                done.size,
                fileResults(entries, result),
                undefined,
                result.volumes,
                undefined,
                { code: "personal" },
              );
            }}
          />
        ) : filter === "lost" ? (
          <Remnants
            count={totalLost}
            owner={owner}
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
                {cloudReadOnly ? (
                  <b>
                    {tr("Файлы")}{" "}
                    <span className="quantity">{visible.length}</span>
                  </b>
                ) : (
                  <label>
                    <input
                      type="checkbox"
                      ref={(el) => {
                        if (el) el.indeterminate = partial;
                      }}
                      disabled={
                        busy || !bulk.length || bulk.every(protectedCopy)
                      }
                      checked={allMarked}
                      onChange={() => mark(bulk, !allMarked)}
                    />{" "}
                    {onlySelected
                      ? tr("Все выбранные")
                      : isCloud
                        ? tr("Локальные копии")
                        : bulk !== visible
                          ? tr("Только кэш и очистка")
                          : filter === "duplicates"
                            ? tr("Лишние копии")
                            : filter === "all"
                              ? tr("Все")
                              : names[filter]}{" "}
                    <span className="quantity">{bulkCount}</span>
                  </label>
                )}
                {search(tr("Поиск по пути"))}
                {(page === "files" || isCloud) && (
                  <FileFilters
                    value={limits}
                    tab={isCloud ? "cloud" : filter}
                    onChange={(v) => {
                      viewSelected(false);
                      setLimits(v);
                    }}
                  />
                )}
                {filter === "duplicates" && page === "files" && (
                  <Select
                    label={tr("Порядок групп")}
                    value={groupOrder}
                    change={groupBy}
                    options={{
                      savings: tr("По экономии"),
                      count: tr("По числу копий"),
                      name: tr("По имени"),
                      date: tr("По дате"),
                    }}
                  />
                )}
                {!inVault && filter !== "duplicates" && (
                  <Select
                    label={tr("Сортировка")}
                    value={sort}
                    change={(k) => {
                      setSort(k);
                      direction(k !== "size");
                    }}
                    options={{
                      size: tr("По размеру"),
                      path: tr("По пути"),
                      name: tr("По имени"),
                      date: tr("По дате"),
                    }}
                  />
                )}
                {!inVault && filter !== "duplicates" && (
                  <button
                    className="soft filterButton"
                    title={ascending ? tr("По возрастанию") : tr("По убыванию")}
                    aria-label={tr("Сменить направление")}
                    onClick={() => direction(!ascending)}
                  >
                    {ascending ? (
                      <ArrowUp size={16} />
                    ) : (
                      <ArrowDown size={16} />
                    )}
                  </button>
                )}
              </div>
            )}
            {page === "files" && filter === "downloads" && (
              <div className="copyNote dupNote">
                <small>
                  {tr(
                    "Если приложение не подтвердило загрузку, источник неизвестен.",
                  )}
                </small>
                <Select
                  label={tr("Источник загрузки")}
                  value={downloadFrom}
                  change={sourceFilter}
                  options={{
                    all: tr("Все источники"),
                    ...Object.fromEntries(
                      Object.entries(origins).map(([k, n]) => [k, k + " " + n]),
                    ),
                  }}
                />
              </div>
            )}
            {page === "files" && filter === "installers" && (
              <div className="copyNote dupNote">
                <small>
                  {installers.busy
                    ? tr("Читаем сведения о пакетах…")
                    : installers.error ||
                      (setupMode === "checked"
                        ? tr("Проверяем назначение пакетов без запуска.")
                        : tr(
                            "Образы и неопознанные программы доступны для просмотра.",
                          ))}
                </small>
                {installers.error && (
                  <button className="link" onClick={installers.retry}>
                    {tr("Повторить")}
                  </button>
                )}
                <Select
                  label={tr("Тип пакета")}
                  value={setupMode}
                  change={setupView}
                  options={{
                    checked: tr("Установщики"),
                    images: tr("Образы ISO и IMG"),
                    other: tr("Без подтверждения"),
                  }}
                />
              </div>
            )}
            {filter === "duplicates" &&
              (visible.length > 0 || recent !== "all") && (
                <div className="copyNote dupNote">
                  <small>
                    {recent === "all"
                      ? Object.keys(pinnedByUser.current).length
                        ? tr("У копий, закреплённых вручную, приоритет.")
                        : tr("Жёсткие ссылки могут уменьшить экономию.")
                      : tr("По дате создания, вместе с прежними копиями.")}
                  </small>
                  {page === "files" && (
                    <Select
                      label={tr("Давность копий")}
                      value={recent}
                      change={recentOnly}
                      options={{
                        all: tr("Все группы"),
                        recent: tr("За 3 месяца"),
                      }}
                    />
                  )}
                  {page === "files" && (
                    <Select
                      label={tr("Какую копию оставить")}
                      options={{
                        custom: tr("Выбрать вручную"),
                        newest: tr("Оставить новую"),
                        oldest: tr("Оставить старую"),
                        ...(personal.some(
                          (i) => i.group && (i.known ?? i.kind) === "documents",
                        )
                          ? { documents: tr("Оставить в документах") }
                          : {}),
                        ...(personal.some(
                          (i) => i.group && (i.known ?? i.kind) === "pictures",
                        )
                          ? { pictures: tr("Оставить в изображениях") }
                          : {}),
                      }}
                      value={strategy}
                      change={keepBy}
                    />
                  )}
                </div>
              )}
            {page === "files" && query.trim() && (
              <small>{tr("Выбор ветки только по совпадениям")}</small>
            )}
            <ScrollBox label={names[page]} key={filter + query}>
              {!visible.length && (
                <div className="empty">
                  {inVault && !items.length ? <ArchiveRestore /> : <Check />}
                  {items.length
                    ? tr("Совпадений нет")
                    : inVault
                      ? tr("Больше нет файлов из предыдущих версий")
                      : tr("Подходящих файлов нет")}
                </div>
              )}
              {page === "files" ? (
                <FileTree
                  menu={fileMenu}
                  groupOrder={groupOrder}
                  ascending={ascending}
                  grouping={limits.group}
                  clock={limits.clock}
                  installers={
                    filter === "installers" ? installers.info : undefined
                  }
                  files={visible}
                  folders={report?.folders}
                  sort={sort}
                  duplicates={filter === "duplicates"}
                  keep={keepExactly}
                  pins={kept}
                  searching={!!query.trim()}
                  selected={selected}
                  busy={busy}
                  blocked={protectedCopy}
                  mark={mark}
                  reveal={(item) => showFolder(item.id)}
                />
              ) : (
                <>
                  {page === "clean" ? (
                    <CleanupGroups
                      files={visible}
                      selected={selected}
                      mark={mark}
                      render={fileRow}
                    />
                  ) : (
                    visible.slice(0, limit).map(fileRow)
                  )}
                  {page !== "clean" && visible.length > limit && (
                    <ListEnd
                      cursor={limit}
                      load={() => setLimit(limit + 100)}
                    />
                  )}
                </>
              )}
            </ScrollBox>
            {!cloudReadOnly && items.length > 0 && (
              <footer>
                <div className="scopeCount">
                  <b>
                    {picked.length ? (
                      <>
                        {tr("Выбрано ")}
                        {picked.length}{" "}
                        <span className="readout">
                          {isCloud
                            ? tr("На ПК ") + size(releaseBytes(picked))
                            : size(sum(picked))}
                        </span>
                      </>
                    ) : hiddenCount > 0 ? (
                      tr("Выбор скрыт фильтром")
                    ) : (
                      tr("Ничего не выбрано")
                    )}
                  </b>
                  {onlySelected ? (
                    <button
                      className="link"
                      onClick={() => viewSelected(false)}
                    >
                      {tr("К списку")}
                    </button>
                  ) : (
                    hiddenCount > 0 && (
                      <button className="link" onClick={seeSelection}>
                        {tr("Все выбранные")}{" "}
                        <span className="quantity">{allPicked.length}</span>
                      </button>
                    )
                  )}
                  {!inVault && allPicked.length > 0 && (
                    <Protect
                      paths={allPicked.map((i) => i.path)}
                      label={tr("Все выбранные файлы") + " " + allPicked.length}
                      module={page === "smart" ? undefined : page}
                    />
                  )}
                  {allPicked.length > 0 && (
                    <button
                      className="link"
                      onClick={() => {
                        viewSelected(false);
                        draft.decide(
                          allPicked.map((i) => i.id),
                          false,
                        );
                      }}
                    >
                      {tr("Снять выбор")}
                    </button>
                  )}
                </div>
                {inVault && (
                  <button
                    disabled={!picked.length || busy}
                    className="soft"
                    onClick={() => confirm("restore")}
                  >
                    {tr("Восстановить")}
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
                    ? tr("Обработка…")
                    : isCloud
                      ? tr("Только в облаке")
                      : tr("Удалить")}
                </button>
              </footer>
            )}
          </>
        )}
      </>
    );
  }
  function appRemoved(uninstall: Product, result: RemovalResult) {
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
    const removed = (result.lines ?? []).filter(
      (l) => l.selected && l.status === "cleaned" && l.size > 0,
    );
    record(
      tr("Удаление программы"),
      uninstall.name + tr(" Дополнительно удалено ") + result.removed,
      sum(removed),
      removed.length,
      result.lines?.map((l) => ({
        kind: "removal",
        status: l.status,
        bytes: l.size,
      })),
    );
  }
  function system() {
    if (page === "speed" && mode === "upkeep")
      return (
        <>
          {title(tr("Обслуживание компьютера"))}
          <PerformanceTabs mode={mode} open={setMode} />
          <Upkeep
            history={log}
            sys={sys}
            report={report}
            lock={setBusy}
            done={(title, detail) => {
              record(title, detail);
              notify(detail);
            }}
            open={(key) => {
              if (key === "startup") manage("startup");
              else if (key === "bins") shortcutAction(key);
              else go(key);
            }}
          />
        </>
      );
    if (
      page === "speed" &&
      (mode === "health" || mode === "background" || mode === "startup")
    )
      return (
        <>
          {title(
            mode === "health"
              ? tr("Показатели в реальном времени")
              : mode === "startup"
                ? tr("Управление запуском при входе в Windows")
                : tr("Службы и задания вне папки Windows"),
          )}
          <PerformanceTabs mode={mode} open={setMode} />
          {mode !== "health" ? (
            <LaunchItems
              key={mode}
              startup={mode === "startup"}
              brokenOnly={brokenOnly}
              refresh={info}
              record={record}
            />
          ) : (
            <Health
              health={health}
              readings={readings}
              details={hardware}
              show={readHardware}
              initial={openPower ? "power" : undefined}
              changed={(out) => {
                setDisk(undefined);
                if (out)
                  record(
                    tr("Очистка внешнего диска"),
                    tr("Удалено ") + out.success.length,
                    0,
                    out.success.length,
                    [],
                    undefined,
                    out.volumes,
                  );
                void info();
              }}
              monitor={monitor}
              manage={route}
              disk={(d) => {
                go("space");
                setDisk(undefined);
                setInitialSource(d);
              }}
            />
          )}
        </>
      );
    if (page === "speed" && mode !== "overview")
      return (
        <>
          {title(tr("Использование памяти и процессора"))}
          <Performance
            id={processId}
            clear={() => focusProcess("")}
            open={(m) => {
              focusProcess("");
              setMode(m);
            }}
            notify={notify}
          />
        </>
      );
    return (
      <>
        {title(
          [sys?.hostName, sys?.os].filter(Boolean).join(" ") ||
            tr("Сведения Windows"),
          () => {
            void info();
            invalidate((n) => n + 1);
          },
        )}
        {page === "apps" && (
          <div className="tabs appTabs">
            <button
              className={appTab === "installed" ? "on" : ""}
              disabled={busy}
              onClick={() => setAppTab("installed")}
            >
              {tr("Установленные")}
            </button>
            <button
              className={appTab === "libraries" ? "on" : ""}
              disabled={busy}
              onClick={() => setAppTab("libraries")}
            >
              {tr("Игры и библиотеки")}
            </button>
            <button
              disabled={busy}
              className={appTab === "packages" ? "on" : ""}
              onClick={() => setAppTab("packages")}
            >
              {tr("Обновления WinGet")}
            </button>
            <button
              disabled={busy}
              className={appTab === "components" ? "on" : ""}
              onClick={() => {
                chooseUpdates(undefined);
                matchStore("");
                setAppTab("components");
              }}
            >
              {tr("Компоненты")}
            </button>
          </div>
        )}
        {page === "speed" && <PerformanceTabs mode="overview" open={setMode} />}
        {page === "apps" && appTab === "packages" ? (
          <PackageScreen
            initial={packageId}
            packages={packages}
            done={(p, s, success, elapsed) => {
              record(
                tr("Обновления WinGet"),
                p.name + " " + s,
                0,
                0,
                [
                  {
                    kind: "updates",
                    status: success ? "ok" : "unconfirmed",
                    bytes: 0,
                  },
                ],
                undefined,
                undefined,
                undefined,
                { code: "update", elapsed },
              );
              void info();
            }}
            lock={setBusy}
          />
        ) : page === "apps" && appTab === "libraries" ? (
          <Libraries apps={sys?.apps ?? []} review={setUninstall} />
        ) : page === "apps" && appTab === "components" ? (
          <Components
            initial={updateSource}
            filter={storeQuery}
            lock={setBusy}
            done={(source, detail, confirmed, elapsed) => {
              record(
                source,
                detail,
                0,
                0,
                [
                  {
                    kind: "updates",
                    status: confirmed ? "ok" : "unconfirmed",
                    bytes: 0,
                  },
                ],
                undefined,
                undefined,
                undefined,
                { code: "update", elapsed },
              );
              if (confirmed) void info();
            }}
          />
        ) : page === "apps" ? (
          <Applications
            apps={sys?.apps ?? []}
            usage={usage}
            revision={revision}
            settings={() => go("settings")}
            initial={catalogView}
            upgrades={packages.list?.packages ?? []}
            store={(name) => {
              chooseUpdates("updates");
              matchStore(name);
              setAppTab("components");
            }}
            update={(id, check) => {
              focusPackage(id);
              setAppTab("packages");
              if (check) void packages.scan();
            }}
            showLost={(owner, view) => {
              go("files");
              setFilter("lost");
              setFromApps(view);
              setOwner(owner);
            }}
            complete={appRemoved}
          />
        ) : !sys ? (
          <div className="empty">
            {refresh
              ? tr("Получаем сведения…")
              : tr("Нет данных. Попробуйте обновить сводку.")}
          </div>
        ) : page === "speed" ? (
          <>
            <div className="meters">
              {meter(sys.cpu ?? NaN, tr("Процессор"), Cpu, colors[0])}
              {meter(
                100 * (1 - sys.available / sys.ram),
                tr("Память"),
                MemoryStick,
                colors[1],
              )}
              {meter(
                100 * (1 - sys.free / sys.total),
                tr("Диск ") + sys.disk,
                HardDrive,
                colors[2],
              )}
            </div>
            <ScrollBox label={names[page]}>
              {line(
                Layers,
                tr("Автозагрузка"),
                sys.startup.join(", ") || tr("Нет записей"),
                <button className="link" onClick={() => manage("startup")}>
                  {tr("Управлять")}
                  <ChevronRight size={16} />
                </button>,
                colors[3],
              )}
              {line(
                Wind,
                tr("Кэш DNS"),
                tr("Обновить локальные записи сетевых адресов"),
                <button className="link" onClick={() => confirm("dns")}>
                  {tr("Очистить")}
                </button>,
                colors[2],
              )}
              <h3>
                {tr("Процессы по объёму памяти")}{" "}
                <button className="link" onClick={() => setMode("task")}>
                  {tr("Все процессы")}
                  <ChevronRight size={16} />
                </button>
              </h3>
              {sys.processes.map((pr, i) => (
                <div className="process" key={i}>
                  {pr.name}
                  <b>{size(pr.size)}</b>
                </div>
              ))}
            </ScrollBox>
          </>
        ) : null}
      </>
    );
  }
  function assistant() {
    return (
      <Assistant
        health={health}
        monitor={monitor}
        sys={sys}
        sysTime={sysTime}
        report={report}
        checked={analyzed}
        packages={packages}
        log={log}
        ai={ai}
        openEntry={activity.open}
        tab={adviceTab}
        setTab={(tab) => {
          setToast("");
          showAdvice(tab);
        }}
        open={recommendation}
        reload={() => {
          void info();
          readings.retry();
        }}
      />
    );
  }
  const fileTools = [
    "duplicates",
    "photos",
    "large",
    "old",
    "downloads",
    "installers",
  ];
  const fileReady =
    !scanOwner && !!report && (scope === "files" || scope === "smart");
  function openTool(id: string, el: HTMLElement) {
    if (id === "screens") {
      cleanScreens(true);
      return;
    }
    if (id === "dns") {
      shortcutAction(id);
      return;
    }
    const source = { id, query, top: el.closest(".scroll")?.scrollTop ?? 0 };
    if (id === "storage") {
      storageDetails(source);
      return;
    }
    shortcutAction(id);
    returnToTool(source);
  }
  function shortcutAction(id: string) {
    if (id === "messages") {
      go("assistant");
      showAdvice("messages");
      return;
    }
    if (["rules", "monitor", "updatesConfig"].includes(id)) {
      go("settings");
      destination(id === "updatesConfig" ? "updates" : (id as Destination));
      return;
    }
    if (id === "online") {
      go("cloud");
      connect(true);
      return;
    }
    if (["smart", "clean", "cloud", "history"].includes(id)) {
      go(id);
      return;
    }
    if (id === "browserCache") {
      go("privacy");
      return;
    }
    if (["networks", "sites", "recent"].includes(id)) {
      go("privacy");
      changePrivacy(id as PrivacyTab);
      return;
    }
    if (id === "gmail") {
      go("tools");
      connect(true);
      return;
    }
    if (
      ["resources", "bins", "models", "assets", "mail", "build"].includes(id)
    ) {
      if (page !== "tools") go("tools");
      binSource(undefined);
      setDiagnostic(id as Diagnostic);
      clearProgress();
      return;
    }
    if (["camera", "microphone", "location", "privacy"].includes(id)) {
      go("privacy");
      choosePermission(id === "privacy" ? "camera" : id);
      changePrivacy("access");
      return;
    }
    if (["packages", "libraries", "components", "installed"].includes(id)) {
      go("apps");
      setAppTab(id);
      return;
    }
    if (id === "space") {
      go("space");
      return;
    }
    if (id === "lost" || fileTools.includes(id)) {
      go("files");
      if (id === "lost" || fileReady) setFilter(id);
      else shortcut(id);
      return;
    }
    if (id === "dns") {
      confirm("dns");
      return;
    }
    if (["startup", "task", "health", "upkeep", "background"].includes(id)) {
      manage(id as Mode);
      return;
    }
    if (id === "windows" || id === "updates") {
      go("apps");
      chooseUpdates(id);
      setAppTab("components");
    }
  }
  function toolbox() {
    if (diagnostic)
      return (
        <>
          {title(
            {
              mail: tr("Вложения почты"),
              bins: tr("Корзина Windows"),
              build: tr("Кэш проекта"),
              assets: tr("Системные данные"),
              resources: tr("Среды разработки и ИИ"),
              models: "Ollama " + tr("и") + " LM Studio",
            }[diagnostic],
          )}
          <ResourceScreen
            binSource={selectedBin}
            tool={diagnostic}
            progress={progress}
            lock={setBusy}
            done={(title, detail, volumes, stats) => {
              record(
                title,
                detail,
                stats?.bytes ?? 0,
                stats?.files ?? 0,
                stats?.rows ?? [],
                undefined,
                volumes,
                undefined,
                stats
                  ? { code: stats.code, elapsed: stats.elapsed }
                  : undefined,
              );
              setDisk(undefined);
              void info();
            }}
            notify={notify}
          />
        </>
      );
    function toolAction(id: string) {
      if (id === "dns") return tr("Очистить");
      if (
        (fileTools.includes(id) && !fileReady) ||
        (id === "space" && !disk) ||
        id === "lost" ||
        (id === "cloud" && !(report && scope === "cloud")) ||
        (id === "clean" &&
          !(report && (scope === "clean" || scope === "smart"))) ||
        (id === "browserCache" &&
          !(report && (scope === "privacy" || scope === "smart")))
      )
        return tr("К проверке");
      return tr("Открыть");
    }
    const entries: [string, Glyph, string, string][] = [
      [
        "camera",
        Camera,
        tr("Камера"),
        tr("Просмотр и изменение разрешений приложений"),
      ],
      [
        "microphone",
        Mic,
        tr("Микрофон"),
        tr("Доступ приложений к записи звука"),
      ],
      [
        "location",
        MapPin,
        tr("Геолокация"),
        tr("Доступ приложений к расположению"),
      ],
      [
        "networks",
        Network,
        "Wi-Fi",
        tr("Сохранённые профили беспроводных сетей"),
      ],
      [
        "sites",
        NotebookTabs,
        tr("Данные браузера"),
        tr("Вкладки, сайты и расширения Chrome и Edge"),
      ],
      [
        "browserCache",
        LockKeyhole,
        tr("Кэш браузеров"),
        tr("Локальные временные файлы браузеров"),
      ],
      [
        "recent",
        History,
        tr("Недавние"),
        tr("Недавние документы и ярлыки Проводника"),
      ],
      [
        "screens",
        Monitor,
        tr("Протирка экрана"),
        tr("Затемнение всех мониторов на две минуты"),
      ],
      ["dns", Wind, tr("Кэш DNS"), tr("Очистить кэш сетевых адресов")],
      [
        "startup",
        Layers,
        tr("Автозагрузка"),
        tr("Управление запуском программ"),
      ],
      [
        "background",
        Boxes,
        tr("Фоновые элементы"),
        tr("Запланированные задачи, службы и драйверы"),
      ],
      [
        "health",
        Thermometer,
        tr("Состояние ПК"),
        tr("Память, диски, сеть и аккумулятор"),
      ],
      ["upkeep", Wrench, tr("Обслуживание"), tr("Задачи обслуживания Windows")],
      ["task", Cpu, tr("Диспетчер задач"), tr("Просмотр процессов и нагрузки")],
      [
        "storage",
        HardDrive,
        tr("Память устройства"),
        tr("Свободное место на дисках и очистка"),
      ],
      ["updates", Boxes, "Microsoft Store", tr("Обновления приложений")],
      [
        "packages",
        PackageSearch,
        tr("Обновления WinGet"),
        tr("Доступные версии и установка по одной"),
      ],
      [
        "installed",
        PackageMinus,
        tr("Приложения"),
        tr("Деинсталляция и поиск связанных данных"),
      ],
      [
        "components",
        Blocks,
        tr("Компоненты"),
        tr("Дополнения и компоненты приложений"),
      ],
      [
        "smart",
        ScanSearch,
        tr("Умная проверка"),
        tr("Быстрая или полная проверка компьютера"),
      ],
      [
        "clean",
        BrushCleaning,
        tr("Очистка"),
        tr("Временные файлы, журналы и кэш"),
      ],
      ["lost", ScanSearch, tr("Потеряшки"), tr("Найти остатки программ и игр")],
      ["space", HardDrive, tr("Анализ диска"), tr("Выбрать диск или папку")],
      ["duplicates", Copy, tr("Дубликаты"), tr("Сравнить содержимое файлов")],
      [
        "large",
        HardDrive,
        tr("Большие файлы"),
        tr("Распределение файлов по размеру"),
      ],
      [
        "old",
        FileClock,
        tr("Давние файлы"),
        tr("Поиск по дате изменения или доступа"),
      ],
      [
        "downloads",
        Download,
        tr("Загрузки"),
        tr("Файлы из интернета по приложению"),
      ],
      [
        "installers",
        FileArchive,
        tr("Установщики"),
        tr("Пакеты программ и образы дисков"),
      ],
      [
        "cloud",
        Cloud,
        tr("Облако"),
        tr("Папки синхронизации и локальные копии"),
      ],
      [
        "online",
        Cloud,
        tr("Через интернет"),
        tr("Файлы на Google Drive, OneDrive и Dropbox"),
      ],
      ["photos", Images, tr("Похожие снимки"), tr("Сравнить фотографии")],
      [
        "libraries",
        Gamepad2,
        tr("Игры и библиотеки"),
        tr("Источники приложений"),
      ],
      [
        "resources",
        Server,
        tr("Среды разработки и ИИ"),
        tr("Кэши, локальные модели, Docker и WSL"),
      ],
      [
        "models",
        BrainCircuit,
        tr("Модели Ollama"),
        tr("Список моделей и удаление через локальный сервис"),
      ],
      [
        "assets",
        Layers,
        tr("Системные данные"),
        tr("Миниатюры, настройки, профили, резервные копии и история версий"),
      ],
      ["gmail", Mail, "Gmail", tr("Подборки писем, отправители и подписки")],
      [
        "mail",
        FileText,
        tr("Вложения почты"),
        tr("Просмотр временных копий вложений Outlook"),
      ],
      [
        "build",
        Wrench,
        tr("Кэш проекта"),
        tr("Проверить промежуточные файлы в выбранном проекте"),
      ],
      [
        "bins",
        ArchiveX,
        tr("Корзина Windows"),
        tr("Проверить существующие корзины по дискам"),
      ],
      [
        "windows",
        RefreshCw,
        tr("Центр обновления Windows"),
        tr("Проверка обновлений системы"),
      ],
      [
        "privacy",
        LockKeyhole,
        tr("Конфиденциальность"),
        tr("Доступ к устройствам и личным данным"),
      ],
      [
        "history",
        History,
        tr("История"),
        tr("Журнал операций и отчёты за месяц"),
      ],
      [
        "messages",
        Bell,
        tr("Уведомления"),
        tr("Сообщения помощника и монитора"),
      ],
      [
        "rules",
        ShieldCheck,
        tr("Защита файлов"),
        tr("Исключения из проверки и очистки"),
      ],
      [
        "monitor",
        Monitor,
        tr("Монитор в трее"),
        tr("Предупреждения и настройки трея"),
      ],
      [
        "updatesConfig",
        RefreshCw,
        tr("Обновления CleanMyWindows"),
        tr("Канал и частота проверок"),
      ],
    ];
    const tools = entries.filter(([, , name, hint]) =>
      (name + " " + hint).toLowerCase().includes(query.trim().toLowerCase()),
    );
    const pinned = tools.filter(([id]) => favs.includes(id));
    const remaining = tools.filter(([id]) => !favs.includes(id));
    return (
      <>
        <header className="utilityHeading">
          <Gem name="tools" />
          <div className="headingText">
            <h2>{names.tools}</h2>
            {query.trim() && (
              <p role="status">
                {tr("Найдено")} <span className="quantity">{tools.length}</span>
              </p>
            )}
          </div>
          {search(tr("Поиск инструментов"))}
        </header>
        <ScrollBox label={names[page]}>
          {!tools.length && (
            <div className="empty">{tr("Инструменты не найдены")}</div>
          )}
          {[pinned, remaining].map((group, idx) => {
            const flag = idx === 0;
            return (
              <React.Fragment key={idx}>
                {!!pinned.length && !!remaining.length && (
                  <h3>{flag ? tr("Избранное") : tr("Остальные")}</h3>
                )}
                {group.map(([id, I, label, sub]) => {
                  const action = toolAction(id);
                  const pinLabel =
                    (flag ? tr("Открепить ") : tr("Закрепить ")) + label;
                  return (
                    <div key={id} className="line utilityRow">
                      <button
                        className="utilityAction"
                        data-tool={id}
                        aria-label={action + " " + label}
                        onClick={(e) => openTool(id, e.currentTarget)}
                      >
                        <I size={22} />
                        <span className="text">
                          <b>{label}</b>
                          <small>{sub}</small>
                        </span>
                        <span className="utilityVerb">
                          {action !== tr("Открыть") && action}
                          <ChevronRight size={16} />
                        </span>
                      </button>
                      <button
                        className="plain"
                        aria-label={pinLabel}
                        title={pinLabel}
                        aria-pressed={flag}
                        onClick={() => {
                          const updated = flag
                            ? favs.filter((x) => x !== id)
                            : [...favs, id];
                          setFavs(updated);
                          save("favorites", updated);
                          requestAnimationFrame(() =>
                            document
                              .querySelector<HTMLElement>(
                                '[data-tool="' + id + '"] + button',
                              )
                              ?.focus(),
                          );
                        }}
                      >
                        <Pin size={18} fill={flag ? "#ffc251" : "none"} />
                      </button>
                    </div>
                  );
                })}
              </React.Fragment>
            );
          })}
        </ScrollBox>
      </>
    );
  }
  function settings(section: string) {
    const scopeKey = (e: (typeof log)[number]) =>
      e.source ? e.source.action + e.source.id : "pc";
    const sourceOptions: Record<string, string> = {
      all: tr("Все источники"),
      pc: tr("Действия на ПК"),
    };
    const accounts = new Map<string, number>();
    for (const entry of [...log].reverse()) {
      const s = entry.source;
      if (!s) continue;
      if (!accounts.has(s.id)) accounts.set(s.id, accounts.size + 1);
      const label =
        s.action === "local"
          ? tr("Локальная копия")
          : s.action === "remote"
            ? tr("Облачный оригинал")
            : tr("Почта");
      sourceOptions[scopeKey(entry)] = [
        s.provider,
        accounts.get(s.id),
        label,
      ].join("  ");
    }
    const source = Object.hasOwn(sourceOptions, historyScope)
      ? historyScope
      : "all";
    const visibleLog = log.filter(
      (e) =>
        (period === "all" || e.t >= Date.now() - Number(period) * 86400000) &&
        (source === "all" || source === scopeKey(e)),
    );
    const sourceSummary =
      source.startsWith("remote") ||
      source.startsWith("mail") ||
      source.startsWith("local");
    const counts = visibleLog.reduce(
      (acc, e) => {
        const stats = operationStats(e);
        acc.ok += stats.done;
        acc.bad += stats.failed;
        acc.waiting += stats.pending;
        return acc;
      },
      { ok: 0, bad: 0, waiting: 0 },
    );
    return section === "history" ? (
      <>
        <header className="historyTitle">
          <span className="headingText">
            <h2>{tr("История")}</h2>
            <p>{tr("Последние 100 действий на этом компьютере")}</p>
          </span>
          {accounts.size > 0 && (
            <Select
              label={tr("Источник истории")}
              value={source}
              change={filterHistory}
              options={sourceOptions}
            />
          )}
          <Select
            label={tr("Период")}
            value={period}
            change={choosePeriod}
            options={{
              all: tr("Все действия"),
              7: tr("За 7 дней"),
              30: tr("За 30 дней"),
            }}
          />
        </header>
        <div className="summary activity">
          {(sourceSummary
            ? [
                [
                  source.startsWith("remote")
                    ? tr("Удалено в облаке")
                    : source.startsWith("local")
                      ? tr("Освобождено копий")
                      : tr("Действия с почтой"),
                  counts.ok,
                ],
                [tr("Ожидает подтверждения"), counts.waiting],
                [tr("Без подтверждения"), counts.bad],
              ]
            : [
                [
                  tr("Удалено данных"),
                  size(visibleLog.reduce((n, e) => n + (e.bytes || 0), 0)),
                ],
                [
                  tr("Удалено файлов"),
                  visibleLog.reduce((n, e) => n + (e.files || 0), 0),
                ],
                [
                  tr("Удалено программ"),
                  visibleLog.filter(
                    (e) => historyTitle(e.title) === tr("Удаление программы"),
                  ).length,
                ],
              ]
          ).map(([label, n]) => (
            <div key={label}>
              <small>{label}</small>
              <b>{n}</b>
            </div>
          ))}
        </div>
        <div className="tools reportNav">
          <button
            className="link"
            onClick={() => {
              returnToAdvice(false);
              go("assistant");
              showAdvice("tips");
            }}
          >
            {healthStatus(health)}
            <ChevronRight size={16} />
          </button>
          <button className="link" onClick={() => showMonth(true)}>
            {tr("Сводка по месяцам")}
            <ChevronRight size={16} />
          </button>
        </div>
        {monthly && (
          <Monthly
            ledger={activity.totals}
            log={log}
            close={() => showMonth(false)}
            report={(entry) => {
              showMonth(false);
              activity.open(entry);
            }}
            health={() => {
              showMonth(false);
              returnToAdvice(false);
              go("assistant");
              showAdvice("tips");
            }}
          />
        )}
        <ScrollBox label={names[page]}>
          {visibleLog.map((e, i) => (
            <ActivityRow
              key={e.id ?? i}
              entry={e}
              open={() => activity.open(e)}
            />
          ))}
          {!visibleLog.length && (
            <div className="empty">
              <History />
              {log.length
                ? tr("За этот период действий нет")
                : tr("Здесь появятся результаты проверок")}
            </div>
          )}
        </ScrollBox>
        {activity.warning && (
          <small className="warn">
            {tr("История не сохранена. Проверьте свободное место.")}
          </small>
        )}
        <footer className="logActions">
          <div className="tools">
            <span>{tr("Хранить историю")}</span>
            <Select
              label={tr("Хранить историю")}
              value={String(activity.days)}
              change={(v) => activity.change(+v)}
              options={Object.fromEntries(
                retentionDays.map((n) => [n, n + tr(" дней")]),
              )}
            />
          </div>
          {!!log.length && (
            <button className="soft" onClick={() => confirm("history")}>
              {tr("Очистить историю")}
            </button>
          )}
        </footer>
      </>
    ) : (
      <>
        <Preferences
          destination={settingsDestination}
          sections={{
            interface: (
              <>
                {" "}
                {line(
                  Monitor,
                  tr("Тема оформления"),
                  theme.preference === "system" ? themes[theme.current] : "",
                  <Select
                    label={tr("Тема оформления")}
                    value={theme.preference}
                    change={theme.choose}
                    options={themes}
                  />,
                )}
                <PalettePicker
                  value={theme.palette}
                  choose={theme.choosePalette}
                />
                {line(
                  Languages,
                  tr("Язык"),
                  language.value === "system"
                    ? locale() === "ru"
                      ? "Русский"
                      : "English"
                    : "",
                  <Select
                    label={tr("Язык")}
                    value={language.value}
                    change={language.choose}
                    options={{
                      system: tr("Как в Windows"),
                      ru: "Русский",
                      en: "English",
                    }}
                  />,
                )}
                {line(
                  Motion,
                  tr("Анимации"),
                  tr("Движение иллюстрации и переходы"),
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={tr("Анимации")}
                    checked={motionEnabled}
                    onChange={() => {
                      save("motion", !motionEnabled);
                      setMotion(!motionEnabled);
                    }}
                  />,
                  colors[1],
                )}
                {line(
                  Volume2,
                  tr("Системные звуки"),
                  tr("Короткий сигнал после проверки, очистки или ошибки"),
                  <input
                    role="switch"
                    type="checkbox"
                    aria-label={tr("Системные звуки")}
                    checked={sounds}
                    onChange={() => {
                      save("cmw.sound", !sounds);
                      setSounds(!sounds);
                    }}
                  />,
                )}
              </>
            ),
            scan: (
              <>
                {" "}
                {line(
                  Clock3,
                  tr("Возраст временных файлов"),
                  tr("Для кэша браузеров, отчётов и временных данных"),
                  <Select
                    label={tr("Возраст")}
                    value={String(days)}
                    change={(value) => {
                      setDays(+value);
                      save("days", +value);
                      setReport(undefined);
                      reset();
                      setMapView(false);
                    }}
                    options={Object.fromEntries(
                      [1, 3, 7, 14, 30].map((n) => [
                        n,
                        n + (n === 1 ? tr(" день") : tr(" дн.")),
                      ]),
                    )}
                  />,
                )}
                {line(
                  ScanSearch,
                  tr("Быстрая проверка"),
                  tr(
                    "Только загрузки для поиска дубликатов. Очистка и кэш остаются в проверке.",
                  ),
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={tr("Быстрая проверка")}
                    checked={quick}
                    onChange={() => {
                      toggleQuick();
                    }}
                  />,
                )}
                {line(
                  ListChecks,
                  tr("Состав проверки"),
                  quick ? tr("Быстрая проверка") : tr("Полная проверка"),
                  <button className="link" onClick={() => configure(true)}>
                    {tr("Настроить")}
                    <ChevronRight size={16} />
                  </button>,
                )}
                {line(
                  PackageSearch,
                  tr("Обновления WinGet"),
                  tr(
                    "Запрашивать обновления у источника winget во время умной проверки.",
                  ),
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={tr("Обновления WinGet")}
                    checked={checkUpdates}
                    onChange={() => {
                      changeWinget(!checkUpdates);
                    }}
                  />,
                )}
              </>
            ),
            clients: (
              <>
                {" "}
                {line(
                  Mail,
                  "Gmail",
                  tr("Подключения к почте на время сеанса"),
                  <button
                    className="link"
                    disabled={busy || scanning}
                    onClick={() => shortcutAction("gmail")}
                  >
                    {tr("Управлять аккаунтами")}
                    <ChevronRight size={16} />
                  </button>,
                )}
                <ExplorerSetting />{" "}
                <AdvicePreference enabled={ai} change={adviceEnabled} />
              </>
            ),
            monitor: (
              <>
                {" "}
                <MonitorSettings
                  monitor={monitor}
                  notify={notify}
                  health={() => route("health")}
                  showWidget={() => previewWidget(true)}
                />
              </>
            ),
            rules: <> {guard.settings}</>,
            updates: (
              <>
                {" "}
                {updates.rows}
                {packageAlerts}
              </>
            ),
            privacy: (
              <>
                {" "}
                {vault.length > 0 &&
                  line(
                    ShieldCheck,
                    tr("Файлы из прошлых версий"),
                    tr("Восстановить или удалить ранее перемещённые файлы"),
                    <button className="link" onClick={() => go("vault")}>
                      {size(sum(vault))}
                      <ChevronRight size={16} />
                    </button>,
                    colors[2],
                  )}
                {line(
                  History,
                  tr("История"),
                  tr("Только на этом компьютере"),
                  <button className="link" onClick={() => go("history")}>
                    {tr("Открыть")}
                    <ChevronRight size={16} />
                  </button>,
                )}
                <UsageSettings usage={usage} />
                <ProfileReset
                  blocked={!!scanOwner || busy}
                  vault={vault.length}
                />
              </>
            ),
            support: (
              <>
                <SystemTools
                  check={systemUi.checks}
                  cleanup={() => go("clean")}
                />{" "}
                <button
                  className="line systemLink"
                  onClick={() => help("feedback")}
                >
                  <CircleHelp size={21} />
                  <span className="text">
                    <b>{tr("Обратная связь")}</b>
                    <small>
                      {tr("Сообщить о проблеме или предложить улучшение")}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
                <Diagnostics log={log} meter={measurements} />
                <div className="settingsAbout">
                  <h3>{tr("О программе")}</h3>
                  <small>
                    {tr("Версия")} {appVersion}
                  </small>
                  <p>
                    {tr(
                      "CleanMyWindows находит дубликаты, временные файлы и остатки удалённых программ.",
                    )}
                  </p>
                </div>
              </>
            ),
          }}
        />
      </>
    );
  }
  const queuedView =
    !!scanOwner &&
    !scanning &&
    (page === "space" ||
      page === "vault" ||
      filter === "lost" ||
      (page === "tools" && !!diagnostic));
  const board = page === "smart" && (scanning || (!home && overview && known));
  const hero =
    board ||
    scanning ||
    (page === "smart"
      ? home
      : !known &&
        !online &&
        !(page === "privacy" && privacyTab !== "cache") &&
        filter !== "lost" &&
        !!details[page]);
  const departing = leavingHome && motion && board && scanning;
  const hasSummary = !scanOwner && scope === "smart" && !!report;
  const stamp =
    preferences || scanning || online
      ? undefined
      : page === "space" && disk
        ? disk.checkedAt
        : page === "files" && filter === "lost"
          ? log.find((e) => historyTitle(e.title) === names.lost)?.t
          : known &&
              (!board || !home) &&
              ["files", "clean", "privacy", "cloud"].includes(page) &&
              (page !== "privacy" || privacyTab === "cache")
            ? analyzed
            : undefined;
  const restoreTool = useRef<typeof toolSource>(undefined);
  React.useLayoutEffect(() => {
    const source = restoreTool.current;
    if (!source || preferences || page !== "tools" || diagnostic || online)
      return;
    restoreTool.current = undefined;
    const trigger = document.querySelector<HTMLElement>(
      '[data-tool="' + source.id + '"]',
    );
    const pane = trigger?.closest(".scroll");
    if (pane) pane.scrollTop = source.top;
    trigger?.focus({ preventScroll: true });
    trigger?.scrollIntoView({ block: "nearest" });
  }, [toolSource, preferences, page, diagnostic, online]);
  const back = () => {
    if (busy || (scanning && !preferences)) return;
    if (
      toolSource &&
      (!preferences ||
        ["rules", "monitor", "updatesConfig"].includes(toolSource.id))
    ) {
      if (preferences) showPreferences(false);
      go("tools");
      returnToTool(undefined);
      setQuery(toolSource.query);
      restoreTool.current = toolSource;
      return;
    }
    if (preferences) {
      showPreferences(false);
      return;
    }
    if (fromDisk && page === "cloud" && !online && !mapView) {
      go("space");
      return;
    }
    if (fromApps && page === "files") {
      go("apps");
      resumeCatalog(fromApps);
      return;
    }
    if (adviceSource && page !== "assistant") {
      returnToAdvice(false);
      go("assistant");
      return;
    }
    if (online) {
      connect(false);
      return;
    }
    if (page === "privacy" && privacyTab !== "cache") {
      changePrivacy("cache");
      return;
    }
    if (page === "tools" && diagnostic) {
      setDiagnostic(undefined);
      return;
    }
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
      const restore = () => {
        reset();
        setPage("smart");
        setHome(false);
        setOverview(true);
      };
      const from = expanded.current;
      expanded.current = undefined;
      if (from?.key === page) revealResult(from, true, motion, restore);
      else restore();
    } else go("smart");
  };
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        document.querySelector("dialog[open], [role=listbox], [role=menu]")
      )
        return;
      if (e.key === "F1") {
        e.preventDefault();
        help("guide");
        return;
      }
      if (
        e.ctrlKey &&
        !e.altKey &&
        !e.metaKey &&
        (e.code === "Comma" || e.key === ",")
      ) {
        e.preventDefault();
        if (!preferences) go("settings");
        destination("search");
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLInputElement>(".settingsHeader input")
            ?.focus(),
        );
      }
      if (e.key === "Escape" && preferences) {
        e.preventDefault();
        back();
        requestAnimationFrame(() =>
          focusBeforeSettings.current?.focus({ preventScroll: true }),
        );
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const texts: Record<string, string[]> = {
    release: [
      tr("Оставить файлы только в OneDrive?"),
      tr(
        "Windows получит запрос освободить локальные копии. Для повторного открытия потребуется интернет. Перед подтверждением дождитесь завершения синхронизации.",
      ),
    ],
    delete: [
      tr("Удалить выбранные файлы?"),
      tr("Файлы будут удалены сразу, без корзины. Отменить удаление нельзя."),
    ],
    restore: [
      tr("Вернуть файлы?"),
      tr("Если папка недоступна или имя занято, файл останется на месте."),
    ],
    purge: [
      tr("Удалить навсегда?"),
      tr(
        "Файлы будут удалены без корзины. Восстановить их в приложении будет невозможно.",
      ),
    ],
    dns: [
      tr("Очистить кэш DNS?"),
      tr("Windows повторно запросит адреса сайтов при следующем подключении."),
    ],
    history: [
      tr("Очистить историю?"),
      tr("Записи и сводки по месяцам будут удалены. Файлы останутся на месте."),
    ],
  };
  return (
    <HistoryPrefs.Provider value={monitor}>
      <Look.Provider value={quickLook.open}>
        <Protections.Provider value={guard}>
          <div
            className={
              "shell " +
              (!preferences && hero && !board && !scanning
                ? "wide "
                : "compact ") +
              (!motion ? "still" : "")
            }
            data-page={visiblePage}
            style={
              {
                "--tone": paint[visiblePage]?.[1] || "#e100dc",
              } as React.CSSProperties
            }
          >
            <aside>
              <div className="brand" data-tauri-drag-region>
                <span>CleanMyWindows</span>
              </div>
              <nav aria-label={tr("Разделы")}>
                <div className="mainSections">
                  {Object.keys(pages).slice(0, 8).map(nav)}
                </div>
                <div className="lower">
                  {nav("tools")}
                  {nav("assistant")}
                  {nav("history")}
                  {nav("settings")}
                </div>
              </nav>
              <button
                className="disk"
                tabIndex={!preferences && hero && !board && !scanning ? 0 : -1}
                disabled={scanning || busy}
                onClick={() => go("space")}
              >
                <b>
                  <HardDrive size={18} />
                  {tr("Диск ")}
                  {sys?.disk || "Windows"}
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
                    ? size(sys.free) + tr(" свободно из ") + size(sys.total)
                    : refresh
                      ? tr("Загрузка…")
                      : tr("Нет данных")}
                </small>
              </button>
            </aside>
            <ErrorHelp.Provider value={() => help("failure")}>
              <main>
                <div
                  className="top"
                  data-tauri-drag-region
                  onDoubleClick={(e) => {
                    if (e.target === e.currentTarget) desk?.toggleMaximize();
                  }}
                >
                  {(preferences ||
                    !hero ||
                    ((adviceSource || toolSource || fromApps || fromDisk) &&
                      !scanning) ||
                    (board && !scanning)) && (
                    <button className="plain" disabled={busy} onClick={back}>
                      <ArrowLeft size={16} />
                      {fromDisk && !preferences && !online && !mapView
                        ? tr("К анализу диска")
                        : fromApps && !preferences && page === "files"
                          ? tr("К программам")
                          : toolSource && !preferences
                            ? tr("К инструментам")
                            : preferences
                              ? tr("Назад")
                              : adviceSource && page !== "assistant"
                                ? tr("К помощнику")
                                : online
                                  ? page === "tools"
                                    ? tr("Мои инструменты")
                                    : tr("К локальным файлам")
                                  : page === "tools" && diagnostic
                                    ? tr("Мои инструменты")
                                    : mapView
                                      ? tr("К списку")
                                      : page === "speed" && mode !== "overview"
                                        ? tr("К обзору")
                                        : filter === "lost"
                                          ? tr("К файлам")
                                          : inVault
                                            ? tr("К настройкам")
                                            : board
                                              ? tr("Начать заново")
                                              : hasSummary
                                                ? tr("К сводке")
                                                : tr("На главную")}
                    </button>
                  )}
                  {preview && <small>{tr("Деморежим")}</small>}
                  {stamp ? (
                    <time
                      className="caption scanTime"
                      dateTime={new Date(stamp).toISOString()}
                    >
                      {tr("Последняя проверка ")}
                      {date(stamp)}
                    </time>
                  ) : null}
                  {!preferences && board && (
                    <span className="caption">{names[visiblePage]}</span>
                  )}
                  <button
                    className="help"
                    aria-label={tr("Справка")}
                    aria-keyshortcuts="F1"
                    onClick={() => help("guide")}
                  >
                    <CircleHelp size={18} />
                  </button>
                  <button
                    aria-label={tr("Свернуть")}
                    onClick={() => desk?.minimize()}
                  >
                    <Minus size={16} />
                  </button>
                  <button
                    aria-label={tr("Развернуть")}
                    onClick={() => desk?.toggleMaximize()}
                  >
                    <Square size={14} />
                  </button>
                  <button
                    aria-label={tr("Закрыть")}
                    disabled={busy || monitor.pending}
                    onClick={() => desk?.close()}
                  >
                    <X size={18} />
                  </button>
                </div>
                <React.Activity mode={preferences ? "hidden" : "visible"}>
                  <section
                    key={page + (hero ? "hero" : "panel")}
                    className={hero ? "stage" : "panel"}
                  >
                    {queuedView ? (
                      <div className="empty scanReturn">
                        <span>{tr("Идёт проверка")}</span>
                        <button className="soft" onClick={() => go(scanOwner!)}>
                          {tr("К проверке")} <ChevronRight size={16} />
                        </button>
                      </div>
                    ) : hero ? (
                      <>
                        {(!board || departing) && intro(departing)}
                        {board && dashboard()}
                      </>
                    ) : online ? (
                      <React.Suspense
                        fallback={
                          <div className="empty" role="status">
                            {tr("Получаем сведения…")}
                          </div>
                        }
                      >
                        {page === "tools" ? (
                          <Gmail log={logOnline} />
                        ) : (
                          <AccountPage mail={false} log={logOnline} />
                        )}
                      </React.Suspense>
                    ) : page === "space" ? (
                      <DiskView
                        key={initialSource?.id}
                        cloud={linkCloud}
                        sys={sys}
                        onDiskChanged={() => {
                          setReport(undefined);
                          select(new Set());
                          void info();
                        }}
                        snapshot={disk}
                        initialSource={initialSource}
                        save={setDisk}
                        progress={progress}
                        clearProgress={clearProgress}
                        notify={notify}
                        record={record}
                        lock={setBusy}
                        motion={motion}
                        openFiles={() => {
                          go("files");
                          if (
                            report &&
                            (scope === "smart" || scope === "files")
                          )
                            setMapView(true);
                        }}
                      />
                    ) : page === "assistant" ? (
                      assistant()
                    ) : page === "tools" ? (
                      toolbox()
                    ) : ["apps", "speed"].includes(page) ? (
                      system()
                    ) : page === "history" ? (
                      settings("history")
                    ) : known ||
                      filter === "lost" ||
                      (page === "privacy" && privacyTab !== "cache") ? (
                      results()
                    ) : (
                      intro()
                    )}
                  </section>
                </React.Activity>
                {preferences && (
                  <section className="panel">{settings("settings")}</section>
                )}
                {toast && (
                  <button
                    role="status"
                    className="toast"
                    onClick={() => setToast("")}
                  >
                    {toast}
                    <X size={16} />
                  </button>
                )}
              </main>
            </ErrorHelp.Provider>
            {insights && (
              <FileSummary
                items={personal}
                names={names}
                series={series}
                installers={installers.info}
                lost={lostTotal}
                close={() => showFiles(false)}
                go={(tab) => {
                  showFiles(false);
                  reset();
                  setFilter(tab);
                }}
              />
            )}
            {menu.menu}
            {quickLook.modal}
            {cleaning && (
              <CleanupStage
                batch={cleaning}
                close={() => showCleaning(undefined)}
                history={() => {
                  showCleaning(undefined);
                  go("history");
                }}
              />
            )}
            {widget && (
              <WidgetPreview
                dismiss={() => previewWidget(false)}
                open={route}
              />
            )}
            {plan && report && (
              <CarePlan
                chosen={include}
                extend={() =>
                  void scan(false, null, report.limit ?? report.files.length)
                }
                draft={draft}
                kept={kept}
                packages={packages}
                names={names}
                report={report}
                lock={setBusy}
                close={() => showPlan(false)}
                done={(result, entries, detail, extra, elapsed) => {
                  const done = new Set(result?.success);
                  const bytes = sum(entries.filter((i) => done.has(i.id)));
                  if (done.size) {
                    const files = report.files.filter((i) => !done.has(i.id));
                    const groups = new Map<number, number>();
                    for (const i of files)
                      if (i.group)
                        groups.set(i.group, (groups.get(i.group) ?? 0) + 1);
                    setReport({
                      ...report,
                      files: files.map((i) =>
                        i.group && groups.get(i.group) === 1
                          ? { ...i, group: null }
                          : i,
                      ),
                    });
                    setDisk(undefined);
                    addTask(
                      (prev) =>
                        new Set(
                          [...prev].filter((k) => {
                            if (k === "clean" || k === "privacy")
                              return candidates(files, k).length > 0;
                            if (k === "files")
                              return [...groups.values()].some((n) => n > 1);
                            return true;
                          }),
                        ),
                    );
                    select(
                      (prev) =>
                        new Set([...prev].filter((id) => !done.has(id))),
                    );
                  }
                  record(
                    tr("План действий"),
                    detail,
                    bytes,
                    done.size,
                    [...fileResults(entries, result), ...extra],
                    undefined,
                    result?.volumes,
                    undefined,
                    { elapsed, code: "plan" },
                  );
                  void info();
                }}
              />
            )}
            {config && (
              <ScanOptions
                quick={quick}
                names={names}
                disabled={blocked[profileKey] ?? []}
                winGet={checkUpdates}
                close={() => configure(false)}
                save={(keys, winget) => {
                  const b = { ...blocked, [profileKey]: keys };
                  block(b);
                  save("blockedSources", b);
                  changeWinget(winget);
                  configure(false);
                }}
              />
            )}
            {replaceScan && (
              <ResetScan
                close={() => askScan(undefined)}
                proceed={replaceScan}
              />
            )}
            {activity.opened && (
              <ActivityReport
                entry={activity.opened}
                close={() => activity.open(undefined)}
              />
            )}
            {guard.prompt}
            {outcome && (
              <OperationResult
                {...outcome}
                close={() => setOutcome(undefined)}
                retry={() => {
                  const done = new Set([
                    ...outcome.outcome.success,
                    ...(outcome.outcome.pending ?? []),
                  ]);
                  select(
                    new Set(
                      outcome.entries
                        .filter((i) => !done.has(i.id))
                        .map((i) => i.id),
                    ),
                  );
                  seeSelection();
                  setOutcome(undefined);
                }}
              />
            )}
            {cloudOrigin && (
              <CloudSources
                fromDisk={cloudOrigin}
                dismiss={() => linkCloud("")}
                scan={(account) => {
                  go("cloud");
                  returnToDisk(true);
                  readCloud(account);
                }}
              />
            )}
            {storageOverview && (
              <StorageOverview
                close={() => storageDetails(undefined)}
                open={(id, source) => {
                  storageDetails(undefined);
                  shortcutAction(id);
                  if (source) {
                    setDisk(undefined);
                    setInitialSource(source);
                  }
                  returnToTool(storageOverview);
                }}
              />
            )}
            <Locations />
            {darken && <ScreenStart close={() => cleanScreens(false)} />}
            {support && (
              <Help
                close={() => help(undefined)}
                feedback={support === "feedback"}
                page={visiblePage}
                title={names[visiblePage]}
                failure={
                  support === "failure" ||
                  !!(
                    (readings.issue && page === "speed") ||
                    (systemError && (page === "apps" || page === "speed"))
                  )
                }
                tab={
                  page === "files"
                    ? fileShortcut || filter
                    : page === "privacy"
                      ? privacyTab
                      : page === "speed"
                        ? mode
                        : page === "apps"
                          ? appTab
                          : diagnostic
                }
                online={!preferences && online}
              />
            )}
            {systemUi.modal}
            {updates.modal}
            {uninstall && (
              <Uninstall
                app={uninstall}
                close={() => {
                  setUninstall(undefined);
                  info();
                }}
                complete={(result) => appRemoved(uninstall, result)}
              />
            )}
            <dialog
              ref={modal}
              onCancel={() => confirm("")}
              aria-labelledby="confirm-title"
              aria-describedby="confirm-copy"
            >
              <h2 id="confirm-title">{texts[dialog]?.[0]}</h2>
              <p id="confirm-copy">{texts[dialog]?.[1]}</p>
              {msg[dialog] && (
                <>
                  <b>
                    {picked.length ? (
                      <>
                        {tr("Выбрано ")}
                        {picked.length}{" "}
                        <span className="readout">
                          {isCloud
                            ? tr("На ПК ") + size(releaseBytes(picked))
                            : size(sum(picked))}
                        </span>
                      </>
                    ) : (
                      tr("Ничего не выбрано")
                    )}
                  </b>
                  {dialog === "delete" &&
                    picked.some((i) => category(i) === "files") && (
                      <p className="warn">
                        {tr("Вы выбрали личные файлы. Проверьте список.")}
                      </p>
                    )}
                  {page === "files" ? (
                    <>
                      {picked.length >
                        visible.filter((i) => selected.has(i.id)).length && (
                        <p className="warn">
                          {tr("Есть выбранные файлы за пределами фильтра.")}
                        </p>
                      )}
                      <ReviewTree files={picked} folders={report?.folders} />
                    </>
                  ) : (
                    <div className="review">
                      {picked.map((i) => (
                        <small key={i.id}>{i.path}</small>
                      ))}
                    </div>
                  )}
                </>
              )}
              <div className="buttons">
                <button className="soft" autoFocus onClick={() => confirm("")}>
                  {tr("Отмена")}
                </button>
                {dialog && (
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
                        activity.clear();
                        receipts.clear();
                      } else void clearDns();
                      confirm("");
                    }}
                  >
                    {msg[dialog] || tr("Очистить")}
                  </button>
                )}
              </div>
            </dialog>
          </div>
        </Protections.Provider>
      </Look.Provider>
    </HistoryPrefs.Provider>
  );
}
const tray = preview
  ? new URLSearchParams(location.search).has("tray")
  : getCurrentWindow().label === "monitor";
const screenOnly = !preview && getCurrentWindow().label.startsWith("screen-");
if (screenOnly) document.documentElement.dataset.screen = "true";
else if (tray) document.documentElement.dataset.widget = "true";
else {
  try {
    migrate(localStorage);
  } catch {}
}
createRoot(document.getElementById("root")!).render(
  screenOnly ? (
    <ScreenCover />
  ) : (
    <>
      <GlyphLibrary />
      <StoragePaint />
      {tray ? <TrayWidget /> : <App />}
    </>
  ),
);
