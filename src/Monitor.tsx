import { HelpLink } from "./Help";
import { VolumeWidget, Removable } from "./Volumes";
import { healthStatus } from "./signalText";
import type { Assessment } from "./assessment";
import { useEffect, useId, useState, useRef } from "react";
import { Readings, readingTitle, ReadingSheet, type Reading } from "./Readings";
import { listen } from "@tauri-apps/api/event";
import {
  Accessories,
  Cells,
  Temperature,
  type Battery,
  type Track,
  type Devices,
} from "./Sensors";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  BatteryCharging,
  ChevronRight,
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
  Check,
  HardDrive,
} from "./Glyphs";
import { call, preview, size, date } from "./api";
import { tr, locale, useLanguage } from "./i18n";
import { useTheme } from "./theme";
import { RailIcon } from "./Scene";
import { DriveGlyph } from "./StorageArt";
import { ScrollBox } from "./Controls";
import {
  memory,
  pct,
  rate,
  readOptions,
  spaceStatus,
  useSamples,
  type MonitorController,
  type Options,
  type Sample,
} from "./monitoring";
import type { Source } from "./Storage";
import "./monitor.css";

type Route = (page: string) => void;
type Point = number | null | undefined;

function Trace({ values }: { values: Point[] }) {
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
  stale = false,
  inspect,
}: {
  values: Sample[];
  stale?: boolean;
  inspect: (key: Reading) => void;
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
        const hint = stale
          ? data
            ? tr("Последний замер")
            : tr("Нет данных")
          : v == null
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
          <button
            type="button"
            className={"loadSeries " + id}
            key={id}
            title={hint}
            aria-label={label}
            aria-description={pct(v) + " " + hint}
            onClick={() => inspect(id)}
          >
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
          </button>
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
export function TrayWidget() {
  useTheme();
  return <WidgetBody />;
}

// The in-app preview already inherits the main window's active palette.
function WidgetBody({
  dismiss,
  onOpen,
}: {
  dismiss?: () => void;
  onOpen?: Route;
}) {
  useLanguage();
  const opts = readOptions();
  const [detail, inspect] = useState<Reading | "disk">(),
    [volume, chooseDisk] = useState("");
  const { values, sample, issue, drives, retry } = useSamples();
  type SmartRun = {
    id: string;
    active: boolean;
    completed: boolean;
    checked: number;
    quick: boolean;
  };
  const [shared, refresh] = useState<SmartRun>(),
    [smart, switchMode] = useState(false),
    [requested, request] = useState(false);
  const [scan, result] = useState<{
    bytes: number;
    count: number;
    partial: boolean;
  }>();
  const [loading, busy] = useState(false);
  const [error, warn] = useState("");
  const disk =
    drives?.find((v) => v.id === volume) ??
    drives?.find((v) => v.system) ??
    drives?.[0];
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
  useEffect(() => {
    if (preview || onOpen) return;
    let active = true;
    let polling = false;
    async function poll() {
      if (!active || polling || document.hidden) return;
      polling = true;
      try {
        const r = await call<SmartRun>("monitor_scan", { command: "status" });
        if (active) {
          refresh(r);
          if (r.active) switchMode(true);
          if (r.active || r.completed) request(false);
        }
      } catch (e) {
        if (active) warn(String(e));
      } finally {
        polling = false;
      }
    }
    void poll();
    const interval = setInterval(poll, 1000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);
  useEffect(() => {
    if (!requested) return;
    const t = setTimeout(() => {
      request(false);
      warn(tr("Проверьте главное окно"));
    }, 10000);
    return () => clearTimeout(t);
  }, [requested]);
  const alert = opts.tips
    ? sample?.pressure === "high"
      ? { text: tr("Нехватка памяти"), route: "ram" as const }
      : disk && spaceStatus(opts, disk)
        ? { text: tr("Мало места на диске"), route: "disk" as const }
        : sample?.battery?.ac === false &&
            sample.battery.percent != null &&
            sample.battery.percent <= 15
          ? { text: tr("Мало заряда"), route: "power" as const }
          : null
    : null;
  async function smartAction() {
    warn("");
    if (shared?.completed) {
      void open("summary");
      return;
    }
    if (preview || onOpen) {
      void open("scan");
      return;
    }
    if (!shared?.active) request(true);
    try {
      await call("monitor_scan", {
        command: shared?.active ? "stop" : "start",
        id: shared?.id ?? null,
      });
    } catch (e) {
      request(false);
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
        if (detail) {
          inspect(undefined);
          return;
        }
        close();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [detail]);
  return (
    <div
      className={
        "trayWidget" +
        (localStorage.getItem("motion") === "false" ? " still" : "")
      }
    >
      <div className="widgetTop">
        {detail ? (
          <button
            className="plain"
            aria-label={tr("Назад")}
            onClick={() => inspect(undefined)}
          >
            <ArrowLeft size={17} />
          </button>
        ) : (
          <span className="badge">
            <RailIcon name="smart" />
          </span>
        )}
        <strong>
          {detail === "disk"
            ? tr("Диск")
            : detail
              ? readingTitle(detail)
              : "CleanMyWindows"}
        </strong>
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
      {detail ? (
        <div className="widgetDetail" key={detail}>
          {detail === "disk" ? (
            <VolumeWidget
              drive={disk}
              drives={drives ?? []}
              opts={opts}
              change={chooseDisk}
              open={open}
            />
          ) : (
            <Readings compact kind={detail} sample={sample} open={open} />
          )}
          {detail === "network" && (
            <button className="soft" onClick={() => open("health")}>
              {tr("Состояние компьютера")}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="widgetBody">
            <Usage compact values={values} stale={!!issue} inspect={inspect} />
            {disk ? (
              <Capacity d={disk} opts={opts} open={() => inspect("disk")} />
            ) : (
              <p>
                {drives ? tr("Нет доступных дисков") : tr("Получаем сведения…")}
              </p>
            )}
            <button className="widgetLine" onClick={() => inspect("network")}>
              <Network size={17} />
              <span>{tr("Сеть")}</span>
              <Speed sample={sample} />
            </button>
            {sample?.battery && (
              <button className="widgetPower" onClick={() => inspect("power")}>
                <PowerLine sample={sample} />
              </button>
            )}
            <button className="widgetLine" onClick={() => open("tasks")}>
              <Activity size={17} />
              {tr("Диспетчер задач")}
              <ChevronRight size={16} />
            </button>
            <button
              className="widgetLine"
              onClick={() => (alert ? inspect(alert.route) : open("health"))}
            >
              {alert ? <AlertTriangle size={17} /> : <Thermometer size={17} />}
              {alert?.text || tr("Состояние компьютера")}
              <ChevronRight size={16} />
            </button>
            {error ? (
              <small role="alert">{error}</small>
            ) : (
              issue && (
                <button className="link" onClick={retry} title={issue}>
                  {tr("Повторить замер")}
                </button>
              )
            )}
          </div>
          <div className="widgetBottom">
            {smart && (shared?.active || requested) ? (
              <small role="status">
                {requested
                  ? tr("Подготовка")
                  : tr("Проверено файлов ") +
                    (shared?.checked ?? 0).toLocaleString(locale())}
              </small>
            ) : !smart && (scan || loading) ? (
              <small role="status">
                {scan
                  ? size(scan.bytes) +
                    "  " +
                    tr("Файлов ") +
                    scan.count +
                    (scan.partial ? tr(" Частично") : "")
                  : tr("Проверяем временные файлы…")}
              </small>
            ) : (
              <div className="tabs widgetModes">
                <button
                  className={!smart ? "on" : ""}
                  aria-pressed={!smart}
                  onClick={() => switchMode(false)}
                >
                  {tr("Оценка кэша")}
                </button>
                <button
                  className={smart ? "on" : ""}
                  aria-pressed={smart}
                  onClick={() => switchMode(true)}
                >
                  {tr("Умная проверка")}
                </button>
              </div>
            )}
            <button
              className="soft accent"
              disabled={loading || requested}
              onClick={smart ? smartAction : quick}
            >
              {smart && shared?.active ? (
                <X size={17} />
              ) : (
                <ScanSearch size={18} />
              )}
              {smart
                ? shared?.active
                  ? tr("Стоп")
                  : shared?.completed
                    ? tr("К сводке")
                    : tr("Сканировать")
                : scan
                  ? tr("Посмотреть файлы")
                  : tr("Быстрая проверка")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export type Hardware = {
  gpus: string[];
  disks: (Track & {
    volumes?: string[];
    name: string;
    type: string;
    health: string;
    temp: number | null;
    wear: number | null;
    bytes: number;
  })[];
  checked?: number;
  batteries?: Battery[];
  storageError?: string;
  issues?: string[];
  temperatures: (Track & { source?: string; value: number })[];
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
function HardwareData({
  data,
  monitor,
}: {
  data: Hardware;
  monitor: MonitorController;
}) {
  const [sensor, inspect] = useState<
    Track & { value?: number | null; source?: string }
  >();
  return (
    <>
      {data.storageError && <p role="alert">{tr(data.storageError)}</p>}
      {data.checked && (
        <p className="sensorTime">
          {tr("Показания получены")} {date(data.checked)}
        </p>
      )}
      {!!data.issues?.length && (
        <p className="sensorTime" role="status">
          {tr("Windows не передала часть данных")}{" "}
          {data.issues
            .map(
              (key) =>
                (
                  ({
                    gpu: tr("Видеоадаптер"),
                    disks: tr("Накопители"),
                    mapping: tr("Соответствие дисков и томов"),
                    battery: tr("Ёмкость батареи"),
                  }) as Record<string, string>
                )[key],
            )
            .filter(Boolean)
            .join(", ")}
          . {tr("Повторите чтение датчиков.")}
        </p>
      )}
      {data.disks.some((d) => /^(warning|unhealthy)$/i.test(d.health)) && (
        <p className="warn">
          {tr(
            "Сначала сделайте резервную копию важных файлов. Windows сообщает о проблеме с накопителем.",
          )}
        </p>
      )}
      {sensor && (
        <Temperature
          sensor={sensor}
          close={() => inspect(undefined)}
          monitor={monitor}
        />
      )}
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
        <button
          className="line sensorRow"
          key={i}
          onClick={() =>
            inspect({ ...d, value: d.temp, source: "Windows Storage" })
          }
        >
          <DriveGlyph size={27} />
          <span className="text">
            <b>{d.name || tr("Физический диск")}</b>
            <small>
              {[
                d.volumes?.join(", "),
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
          <ChevronRight size={16} />
        </button>
      ))}
      {data.temperatures.map((s, i) => (
        <button className="line sensorRow" key={i} onClick={() => inspect(s)}>
          <Thermometer size={19} />
          <span className="text">
            <b>{s.name}</b>
            <small>
              {s.source || tr("Нет данных")}
              {s.key && monitor.opts.thresholds[s.key]
                ? "  " +
                  tr("Порог предупреждения") +
                  " " +
                  monitor.opts.thresholds[s.key] +
                  " °C"
                : ""}
            </small>
          </span>
          <b>{s.value.toLocaleString(locale())} °C</b>
          <ChevronRight size={16} />
        </button>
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
      {!data.disks.length && !data.issues?.includes("disks") && (
        <div className="line">
          <HardDrive size={19} />
          {tr("Windows не передала состояние накопителей")}
        </div>
      )}
      {data.batteries?.length ? (
        <Cells batteries={data.batteries} checked={data.checked} />
      ) : (
        data.batteryHealth != null && (
          <div className="line">
            <BatteryCharging size={19} />
            <span className="text">
              <b>{tr("Ёмкость батареи")}</b>
              <small>{tr("Полная ёмкость относительно заводской")}</small>
            </span>
            <b>{pct(data.batteryHealth)}</b>
          </div>
        )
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
  monitor,
  initial,
  manage,
  health,
  details,
  show,
  readings,
  disk,
  changed,
}: {
  monitor: MonitorController;
  health: Assessment;
  details?: Hardware;
  show: (v: Hardware) => void;
  readings: ReturnType<typeof useSamples>;
  initial?: Reading;
  manage: (r: string) => void;
  disk: (source: Source) => void;
  changed: (result?: import("./api").Outcome) => void;
}) {
  const { values, sample, issue, drives } = readings;
  const [external, chooseDrive] = useState<Source>(),
    [ejected, forget] = useState("");
  const { opts } = monitor;
  useEffect(() => {
    if (ejected && drives && !drives.some((d) => d.id === ejected)) forget("");
  }, [drives, ejected]);
  const [peripherals, updateDevices] = useState<Devices>();
  const [readingKind, inspect] = useState<Reading | undefined>(initial);
  useEffect(() => {
    if (preview) return;
    const un = listen<Hardware | Devices>("monitor-provider", (e) => {
      const data = e.payload;
      if ("items" in data) updateDevices(data);
      else show(data);
    });
    return () => {
      void un.then((close) => close());
    };
  }, []);
  const [reading, lock] = useState(false);
  const [failed, warn] = useState("");
  const attention = health.state === "attention";
  const status = healthStatus(health);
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
        ) : health.incomplete ? (
          <Activity size={18} />
        ) : (
          <Check size={18} />
        )}
        <b>{status}</b>
        {sample?.uptime != null && (
          <small>{tr("Время работы ") + elapsed(sample.uptime)}</small>
        )}
      </div>
      <Usage
        values={values}
        stale={!!issue && readings.failedSource === "sample"}
        inspect={inspect}
      />
      {readingKind && (
        <ReadingSheet
          kind={readingKind}
          sample={sample}
          open={manage}
          close={() => inspect(undefined)}
        />
      )}
      <ScrollBox label={tr("Показатели компьютера")}>
        {issue && (
          <div className="line monitorIssue" role="alert">
            <div className="text">
              <b>
                {readings.failedSource === "drives"
                  ? tr("Не удалось получить список дисков")
                  : tr("Не удалось обновить показатели")}
              </b>
              <small>
                {issue} <HelpLink />
              </small>
              <small>
                {readings.successAt
                  ? tr("Последний успешный замер ") + date(readings.successAt)
                  : tr("Успешных замеров ещё нет")}
              </small>
            </div>
            <button className="soft" onClick={readings.retry}>
              {tr("Повторить замер")}
            </button>
          </div>
        )}
        <button className="line metricLink" onClick={() => inspect("network")}>
          <Network size={20} />
          <span className="text">
            <b>{tr("Сеть")}</b>
            <small>{tr("Приём и передача за секунду")}</small>
          </span>
          <Speed sample={sample} />
          <ChevronRight size={16} />
        </button>
        {sample?.battery && (
          <button className="line metricLink" onClick={() => inspect("power")}>
            <PowerLine sample={sample} />
            <ChevronRight size={16} />
          </button>
        )}
        {sample &&
          !sample.battery &&
          sample.power_state &&
          sample.power_state !== "present" && (
            <div className="line monitorIssue">
              <Plug size={20} />
              <div className="text">
                <b>{tr("Питание")}</b>
                <small>
                  {sample.power_state === "absent"
                    ? tr("Windows не обнаружила батарею")
                    : sample.power_state === "unknown"
                      ? tr("Windows не определила состояние батареи")
                      : tr("Служба сведений о питании недоступна")}
                </small>
              </div>
              {sample.power_state !== "absent" && !issue && (
                <button className="soft" onClick={readings.retry}>
                  {tr("Повторить замер")}
                </button>
              )}
            </div>
          )}
        {drives
          ?.filter((d) => d.id !== ejected)
          .map((d) => (
            <Capacity
              key={d.id}
              d={d}
              opts={opts}
              open={() => (d.removable ? chooseDrive(d) : disk(d))}
            />
          ))}
        {external && (
          <Removable
            drive={external}
            close={() => chooseDrive(undefined)}
            open={() => disk(external)}
            changed={(out) => {
              if (!out) forget(external.id);
              changed(out);
            }}
          />
        )}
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
              : failed
                ? tr("Повторить чтение")
                : details
                  ? tr("Обновить")
                  : tr("Прочитать датчики")}
          </button>
        </div>
        {failed && (
          <div className="line monitorIssue" role="alert">
            <div className="text">
              <b>{tr("Не удалось прочитать датчики")}</b>
              <small>{failed}</small>
              {details?.checked && (
                <small>
                  {tr("Последний успешный замер ")}
                  {date(details.checked)}
                </small>
              )}
            </div>
          </div>
        )}
        {details && <HardwareData data={details} monitor={monitor} />}
        <Accessories monitor={monitor} updates={peripherals} />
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
      <WidgetBody dismiss={dismiss} onOpen={open} />
    </dialog>
  );
}
