import { useEffect, useId, useState, useRef } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowDown,
  ArrowUp,
  BatteryCharging,
  ChevronRight,
  Clock3,
  Cpu,
  MemoryStick,
  Monitor as Display,
  Network,
  RefreshCw,
  Settings,
  ScanSearch,
  Thermometer,
  Activity,
  X,
  AlertTriangle,
  Plug,
  PackageMinus,
  Check,
  HardDrive,
  Search,
} from "./Glyphs";
import { call, preview, size, date, type Info } from "./api";
import { tr, locale, useLanguage } from "./i18n";
import { useTheme } from "./theme";
import { RailIcon } from "./Scene";
import { DriveGlyph } from "./StorageArt";
import { Select, ScrollBox } from "./Controls";
import {
  memory,
  pct,
  rate,
  readOptions,
  spaceStatus,
  useSamples,
  message,
  type MonitorController,
  type Options,
  type Sample,
} from "./monitoring";
import type { Source } from "./Storage";
import "./monitor.css";

type Route = (page: string) => void;
type Reading = number | null | undefined;

function Trace({ values }: { values: Reading[] }) {
  const id = "trace" + useId().replace(/:/g, "");
  let run = false;
  let d = "";
  values.forEach((v, i) => {
    if (v == null) {
      run = false;
      return;
    }
    const x = (30 - values.length + i) * 5;
    const y = 34 - (32 * Math.min(100, Math.max(0, v))) / 100;
    d += (run ? "L" : "M") + x + " " + y;
    run = true;
  });
  return (
    <svg
      className="trend"
      viewBox="0 0 145 38"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".33" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {d && !d.slice(1).includes("M") && (
        <path
          d={d + "L145 38 H" + (30 - values.length) * 5 + "Z"}
          fill={"url(#" + id + ")"}
        />
      )}
      <path
        d={d}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        fill="none"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function Usage({
  values,
  compact = false,
}: {
  values: Sample[];
  compact?: boolean;
}) {
  const data = values.at(-1);
  const fields = [
    ["cpu", tr("Процессор"), Cpu, (s: Sample) => s.cpu],
    ["ram", tr("Память"), MemoryStick, memory],
    ["gpu", "GPU", Display, (s: Sample) => s.gpu],
  ] as const;
  return (
    <div className={"loadGraphs" + (compact ? " mini" : "")}>
      {fields.map(([id, label, Icon, get]) => {
        const v = data ? get(data) : null;
        const hint =
          v == null
            ? values.length < 2
              ? tr("Получаем данные…")
              : tr("Нет данных")
            : id === "ram" && data?.total && data.available != null
              ? compact
                ? size(data.total - data.available)
                : size(data.total - data.available) +
                  tr(" из ") +
                  size(data.total)
              : id === "gpu"
                ? tr("Самый загруженный блок")
                : tr("Сейчас");
        return (
          <div className={"loadSeries " + id} key={id} title={hint}>
            <div>
              <Icon size={16} />
              {label}
            </div>
            {compact ? (
              <div className="loadRing">
                <svg viewBox="0 0 84 84" aria-hidden>
                  <circle r="37" cx="42" cy="42" />
                  <circle
                    r="37"
                    cx="42"
                    cy="42"
                    pathLength="100"
                    strokeDasharray={String(v ?? 0) + " 100"}
                    opacity={v ? 1 : 0}
                    transform="rotate(-90 42 42)"
                  />
                </svg>
                <b>{pct(v)}</b>
              </div>
            ) : (
              <>
                <b>{pct(v)}</b>
                <Trace values={values.map(get)} />
              </>
            )}
            {!compact && <small>{hint}</small>}
          </div>
        );
      })}
    </div>
  );
}

function PowerLine({ sample }: { sample?: Sample }) {
  const b = sample?.battery;
  if (!b) return null;
  return (
    <div className="powerLine">
      {b.charging ? <BatteryCharging size={17} /> : <Plug size={17} />}
      <span>
        {b.charging
          ? tr("Заряжается")
          : b.ac
            ? tr("От сети")
            : b.ac === false
              ? tr("От батареи")
              : tr("Батарея")}
      </span>
      {!b.ac && b.remaining != null && (
        <small>
          {Math.round(b.remaining / 60)} {tr("мин")}
        </small>
      )}
      <b>{pct(b.percent)}</b>
    </div>
  );
}
function Speed({ sample }: { sample?: Sample }) {
  return (
    <div className="bandwidth">
      <span title={tr("Получение")}>
        <ArrowDown size={16} />
        {rate(sample?.rx)}
      </span>
      <span title={tr("Отправка")}>
        <ArrowUp size={16} />
        {rate(sample?.tx)}
      </span>
    </div>
  );
}
function Capacity({
  d,
  opts,
  open,
}: {
  d: Source;
  opts: Options;
  open: () => void;
}) {
  const low = spaceStatus(opts, d);
  return (
    <button className="driveCapacity" onClick={open} title={d.root}>
      <DriveGlyph size={32} removable={d.removable} />
      <span className="meterContent">
        <span>
          <b>
            {d.drive.slice(0, 2)} {d.name}
          </b>
          <small className={low ? "lowSpace" : ""}>
            {tr("Свободно ") + size(d.free)}
          </small>
        </span>
        <span className="bar">
          <i
            className={low ? "lowFill" : ""}
            style={{
              width:
                Math.min(
                  100,
                  Math.max(0, d.total ? 100 - (d.free * 100) / d.total : 0),
                ) + "%",
            }}
          />
        </span>
      </span>
      <ChevronRight size={16} />
    </button>
  );
}
export function TrayWidget({
  dismiss,
  onOpen,
}: {
  dismiss?: () => void;
  onOpen?: Route;
}) {
  useLanguage();
  useTheme();
  const opts = readOptions();
  const { values, sample, issue, drives } = useSamples();
  const [scan, result] = useState<{
    bytes: number;
    count: number;
    partial: boolean;
  }>();
  const [loading, busy] = useState(false);
  const [error, warn] = useState("");
  const disk = drives?.find((v) => v.system) ?? drives?.[0];
  function close() {
    if (dismiss) dismiss();
    else if (!preview) void getCurrentWindow().close();
    else window.close();
  }
  async function open(target: string) {
    if (onOpen) {
      onOpen(target);
      return;
    }
    if (preview) {
      location.assign(
        location.pathname + "?screen=" + encodeURIComponent(target),
      );
      return;
    }
    try {
      await call("monitor_open", { target });
    } catch (e) {
      warn(String(e));
    }
  }
  async function quick() {
    if (scan) {
      void open("clean");
      return;
    }
    busy(true);
    warn("");
    try {
      result(
        await call("monitor_quick", {
          days: Number(localStorage.getItem("days")) || 7,
        }),
      );
    } catch (e) {
      warn(String(e));
    } finally {
      busy(false);
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return (
    <div
      className={
        "trayWidget" +
        (localStorage.getItem("motion") === "false" ? " still" : "")
      }
    >
      <div className="widgetTop">
        <span className="badge">
          <RailIcon name="smart" />
        </span>
        <strong>CleanMyWindows</strong>
        <button
          className="plain"
          aria-label={tr("Настройки")}
          onClick={() => open("settings")}
        >
          <Settings size={17} />
        </button>
        <button className="plain" aria-label={tr("Закрыть")} onClick={close}>
          <X size={18} />
        </button>
      </div>
      <div className="widgetBody">
        <Usage compact values={values} />
        {disk ? (
          <Capacity d={disk} opts={opts} open={() => open("space")} />
        ) : (
          <p>
            {drives ? tr("Нет доступных дисков") : tr("Получаем сведения…")}
          </p>
        )}
        <div className="widgetLine">
          <Network size={17} />
          <span>{tr("Сеть")}</span>
          <Speed sample={sample} />
        </div>
        <PowerLine sample={sample} />
        <button className="widgetLine" onClick={() => open("tasks")}>
          <Activity size={17} />
          {tr("Диспетчер задач")}
          <ChevronRight size={16} />
        </button>
        <button className="widgetLine" onClick={() => open("health")}>
          <Thermometer size={17} />
          {tr("Состояние компьютера")}
          <ChevronRight size={16} />
        </button>
        {(error || issue) && <small role="alert">{error || issue}</small>}
      </div>
      <div className="widgetBottom">
        <small role="status">
          {scan
            ? size(scan.bytes) +
              " " +
              tr("Файлов: ") +
              scan.count +
              (scan.partial ? tr(" Частично") : "")
            : loading
              ? tr("Проверяем временные файлы…")
              : tr("Временные файлы и кэш")}
        </small>
        <button className="soft accent" disabled={loading} onClick={quick}>
          <ScanSearch size={18} />
          {scan ? tr("Посмотреть файлы") : tr("Быстрая проверка")}
        </button>
      </div>
    </div>
  );
}

type Hardware = {
  gpus: string[];
  disks: {
    name: string;
    type: string;
    health: string;
    temp: number | null;
    wear: number | null;
    bytes: number;
  }[];
  temperatures: { name: string; value: number }[];
  batteryHealth: number | null;
};
function healthLabel(value: string) {
  switch (value.toLowerCase()) {
    case "healthy":
      return tr("В норме");
    case "warning":
      return tr("Предупреждение");
    case "unhealthy":
      return tr("Проблемы с диском");
    default:
      return tr("Состояние неизвестно");
  }
}
function HardwareData({ data }: { data: Hardware }) {
  return (
    <>
      {data.gpus.map((name, i) => (
        <div className="line" key={i}>
          <Display size={21} />
          <span className="text">
            <b>{name}</b>
            <small>{tr("Видеоадаптер")}</small>
          </span>
        </div>
      ))}
      {data.disks.map((d, i) => (
        <div className="line" key={i}>
          <DriveGlyph size={27} />
          <span className="text">
            <b>{d.name || tr("Физический диск")}</b>
            <small>
              {[
                d.type === "Unspecified" ? "" : d.type,
                d.bytes ? size(d.bytes) : "",
                d.wear != null
                  ? tr("Износ ") + pct(d.wear)
                  : tr("Износ неизвестен"),
              ]
                .filter(Boolean)
                .join(" ")}
            </small>
          </span>
          <span>{d.temp != null ? d.temp + " °C" : "—"}</span>
          <b
            className={
              /^(warning|unhealthy)$/i.test(d.health) ? "lowSpace" : ""
            }
          >
            {healthLabel(d.health)}
          </b>
        </div>
      ))}
      {data.temperatures.map((s, i) => (
        <div className="line" key={i}>
          <Thermometer size={19} />
          <span className="text">
            <b>{s.name}</b>
          </span>
          <b>{s.value.toLocaleString(locale())} °C</b>
        </div>
      ))}
      {!data.temperatures.length && (
        <div className="line">
          <Thermometer size={19} />
          <span className="text">
            <b>{tr("Температура CPU и GPU")}</b>
            <small>
              {tr("Нет данных от LibreHardwareMonitor или OpenHardwareMonitor")}
            </small>
          </span>
        </div>
      )}
      {!data.disks.length && (
        <div className="line">
          <HardDrive size={19} />
          {tr("Windows не передала состояние накопителей")}
        </div>
      )}
      {data.batteryHealth != null && (
        <div className="line">
          <BatteryCharging size={19} />
          <span className="text">
            <b>{tr("Ёмкость батареи")}</b>
            <small>{tr("Полная ёмкость относительно заводской")}</small>
          </span>
          <b>{pct(data.batteryHealth)}</b>
        </div>
      )}
    </>
  );
}
function elapsed(seconds: number) {
  const days = Math.floor(seconds / 86400);
  return (
    (days ? days + tr(" дн. ") : "") +
    Math.floor((seconds % 86400) / 3600) +
    tr(" ч ") +
    Math.floor((seconds % 3600) / 60) +
    " " +
    tr("мин")
  );
}
export function Health({
  opts,
  manage,
  disk,
}: {
  opts: Options;
  manage: (r: string) => void;
  disk: (source: Source) => void;
}) {
  const { values, sample, issue, drives } = useSamples();
  const [details, show] = useState<Hardware>();
  const [reading, lock] = useState(false);
  const [failed, warn] = useState("");
  const ram = memory(sample);
  const low = drives?.filter((d) => spaceStatus(opts, d)) ?? [];
  const high = ram != null && ram >= opts.memoryPercent;
  const failing = details?.disks.some((d) =>
    /^(warning|unhealthy)$/i.test(d.health),
  );
  const attention = high || low.length || failing;
  const status = failing
    ? tr("Проверьте состояние накопителя")
    : low.length
      ? tr("Мало свободного места")
      : high
        ? tr("Высокая загрузка памяти")
        : !drives?.length || ram == null
          ? tr("Недостаточно данных")
          : tr("Памяти и места на диске достаточно");
  async function query() {
    lock(true);
    warn("");
    try {
      show(await call<Hardware>("hardware_info"));
    } catch (e) {
      warn(String(e));
    } finally {
      lock(false);
    }
  }
  return (
    <>
      <div className="healthCaption">
        {attention ? (
          <AlertTriangle size={18} />
        ) : ram == null || !drives?.length ? (
          <Activity size={18} />
        ) : (
          <Check size={18} />
        )}
        <b>{status}</b>
        {sample?.uptime != null && (
          <small>{tr("Время работы ") + elapsed(sample.uptime)}</small>
        )}
      </div>
      <Usage values={values} />
      <ScrollBox label={tr("Показатели компьютера")}>
        {issue && (
          <div className="line warn" role="alert">
            {issue}
          </div>
        )}
        <div className="line">
          <Network size={20} />
          <span className="text">
            <b>{tr("Сеть")}</b>
            <small>{tr("Приём и передача за секунду")}</small>
          </span>
          <Speed sample={sample} />
        </div>
        {sample?.battery && (
          <div className="line">
            <PowerLine sample={sample} />
          </div>
        )}
        {drives?.map((d) => (
          <Capacity key={d.id} d={d} opts={opts} open={() => disk(d)} />
        ))}
        <div className="line">
          <Thermometer size={21} />
          <div className="text">
            <b>{tr("Датчики и состояние оборудования")}</b>
            <small>
              {tr("Температура, износ SSD и ёмкость батареи, если доступны")}
            </small>
          </div>
          <button className="soft" onClick={query} disabled={reading}>
            <RefreshCw size={16} />
            {reading
              ? tr("Чтение…")
              : details
                ? tr("Обновить")
                : tr("Прочитать датчики")}
          </button>
        </div>
        {failed && (
          <div className="line warn" role="alert">
            {failed}
          </div>
        )}
        {details && <HardwareData data={details} />}
      </ScrollBox>
      <footer className="healthFooter">
        <small>
          {tr("Замер раз в 2 секунды. График за последнюю минуту.")}
        </small>
        <button className="link" onClick={() => manage("settings")}>
          {tr("Настроить монитор")}
          <ChevronRight size={16} />
        </button>
      </footer>
    </>
  );
}

type Item = {
  kind: "service" | "task";
  name: string;
  path: string;
  state: string;
  start: string;
};
function serviceTerm(text: string) {
  const labels: Record<string, string> = {
    Running: tr("Работает"),
    Stopped: tr("Остановлено"),
    Paused: tr("Пауза"),
    Disabled: tr("Отключено"),
    Ready: tr("Готово к запуску"),
    Queued: tr("В очереди"),
    Unknown: tr("Неизвестно"),
    Auto: tr("Автоматически"),
    Manual: tr("Вручную"),
  };
  return labels[text] ?? text;
}
export function Background() {
  const [list, set] = useState<{ items: Item[]; issues: string[] }>();
  const [filter, select] = useState("all");
  const [query, search] = useState("");
  const [loading, busy] = useState(false);
  const [failed, warn] = useState("");
  async function scan() {
    busy(true);
    warn("");
    try {
      set(await call("background_items"));
    } catch (e) {
      warn(String(e));
    } finally {
      busy(false);
    }
  }
  useEffect(() => {
    void scan();
  }, []);
  const rows = (list?.items ?? [])
    .filter(
      (i) =>
        (filter === "all" || i.kind === filter) &&
        [i.name, i.path, serviceTerm(i.state)]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name, locale()));
  const source = (id: string) =>
    id === "service" ? tr("Службы") : tr("Задания");
  const hint = tr("Имя или путь");
  return (
    <>
      <div className="tools">
        <b>
          {tr("Фоновые элементы")}{" "}
          <span className="quantity">{rows.length}</span>
        </b>
        <label className="search">
          <Search size={16} />
          <input
            aria-label={hint}
            placeholder={hint}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <Select
          label={tr("Тип запуска")}
          options={{
            all: tr("Все типы"),
            service: source("service"),
            task: source("task"),
          }}
          change={select}
          value={filter}
        />
        <button
          className="plain"
          disabled={loading}
          onClick={scan}
          aria-label={tr("Обновить список")}
        >
          <RefreshCw size={17} />
        </button>
      </div>
      {failed && (
        <div className="warn" role="alert">
          {failed}
        </div>
      )}
      {list && list.issues.length > 0 && (
        <small>
          {tr("Нет доступа к разделам") +
            " " +
            list.issues.map(source).join(", ")}
        </small>
      )}
      <ScrollBox label={tr("Службы и задания")}>
        {rows.map((entry, i) => (
          <div className="line bgItem" key={i}>
            {entry.kind === "task" ? (
              <Clock3 size={20} />
            ) : (
              <Activity size={20} />
            )}
            <span className="text">
              <b title={entry.name}>{entry.name}</b>
              <small title={entry.path}>{entry.path}</small>
            </span>
            <small title={entry.start}>
              {entry.kind === "service"
                ? source(entry.kind) + " " + serviceTerm(entry.start)
                : source(entry.kind)}
            </small>
            <b>{serviceTerm(entry.state)}</b>
          </div>
        ))}
        {!rows.length && (
          <div className="empty" role="status">
            {loading
              ? tr("Получаем сведения…")
              : failed
                ? tr("Попробуйте обновить список")
                : tr("Нет записей")}
          </div>
        )}
      </ScrollBox>
      <small className="backgroundNote">
        {tr(
          "Только просмотр. Показаны службы и задания с EXE за пределами папки Windows.",
        )}
      </small>
    </>
  );
}
export function Hints({
  sys,
  monitor,
  open,
}: {
  sys?: Info;
  monitor: MonitorController;
  open: Route;
}) {
  const { notice, opts } = monitor;
  const low = !!sys?.total && sys.free < opts.freeGb * 1024 ** 3;
  const memoryHigh =
    !!sys?.ram && (1 - sys.available / sys.ram) * 100 >= opts.memoryPercent;
  const broken = sys?.broken?.length || 0;
  return (
    <>
      {notice && (
        <div className="line">
          <Activity size={20} />
          <span className="text">
            <b>{message(notice)}</b>
            <small>{date(notice.timestamp)}</small>
          </span>
          <button
            className="link"
            onClick={() =>
              open(
                notice.kind === "removed"
                  ? "leftovers"
                  : notice.kind === "remind"
                    ? "smart"
                    : notice.kind === "memory"
                      ? "tasks"
                      : "space",
              )
            }
          >
            {tr("Открыть")}
          </button>
          <button
            className="plain"
            aria-label={tr("Закрыть")}
            onClick={monitor.dismiss}
          >
            <X size={17} />
          </button>
        </div>
      )}
      {low && (
        <div className="line">
          <DriveGlyph size={24} />
          <span className="text">
            <b>
              {tr("Мало места на диске")} {sys.disk}
            </b>
            <small>
              {size(sys.free) +
                " " +
                tr("Меньше заданного порога") +
                " " +
                opts.freeGb +
                " " +
                tr("ГБ")}
            </small>
          </span>
          <button className="link" onClick={() => open("space")}>
            {tr("Анализ диска")}
          </button>
        </div>
      )}
      {memoryHigh && (
        <div className="line">
          <MemoryStick size={20} />
          <span className="text">
            <b>{tr("Высокая загрузка памяти")}</b>
            <small>{tr("Занято более") + " " + opts.memoryPercent + "%"}</small>
          </span>
          <button className="link" onClick={() => open("tasks")}>
            {tr("Диспетчер задач")}
          </button>
        </div>
      )}
      {broken > 0 && (
        <div className="line">
          <PackageMinus size={20} />
          <span className="text">
            <b>{tr("Автозагрузка без программы")}</b>
            <small>
              {tr("Проверьте записи без найденного EXE") + " " + broken}
            </small>
          </span>
          <button className="link" onClick={() => open("startup")}>
            {tr("Проверить")}
          </button>
        </div>
      )}
      <div className="line">
        <Activity size={20} />
        <span className="text">
          <b>{tr("Состояние компьютера")}</b>
          <small>{tr("Нагрузка, сеть и состояние оборудования")}</small>
        </span>
        <button className="link" onClick={() => open("health")}>
          {tr("Открыть")}
          <ChevronRight size={16} />
        </button>
      </div>
    </>
  );
}

export function WidgetPreview({
  dismiss,
  open,
}: {
  dismiss: () => void;
  open: Route;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="widgetPreview"
      ref={ref}
      aria-label={tr("Монитор в трее")}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <TrayWidget dismiss={dismiss} onOpen={open} />
    </dialog>
  );
}
