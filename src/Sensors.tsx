import { useEffect, useState } from "react";
import { call, date } from "./api";
import { Select } from "./Controls";
import { Sheet } from "./Safety";
import { tr, locale } from "./i18n";
import { BatteryCharging, ChevronRight, Plug, RefreshCw } from "./Glyphs";
import { pct, type MonitorController } from "./monitoring";

export type Point = { t: number; v: number };
export type Track = { key?: string; name: string; history?: Point[] };
export type Battery = Track & {
  full?: number;
  design?: number;
  cycles?: number;
  chargeMinutes?: number;
  temp?: number;
  health?: number;
  relative?: boolean;
};
export type Peripheral = {
  key: string;
  name: string;
  kind: string;
  category: string;
  level?: number;
  connected?: boolean;
  state: string;
};
export type Devices = {
  items: Peripheral[];
  checked: number;
  partial: boolean;
};
const thermal = (v?: number | null) =>
  v == null ? tr("Нет данных") : v.toLocaleString(locale()) + " °C";
export function History({ points, unit }: { points?: Point[]; unit: string }) {
  const valid = (points ?? [])
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v))
    .slice(-288);
  if (valid.length < 2)
    return (
      <p>
        {tr(
          "Для сравнения нужны два измерения. Историю датчиков можно включить в настройках.",
        )}
      </p>
    );
  const first = valid[0],
    last = valid.at(-1)!;
  const values = valid.map((p) => p.v),
    min = Math.min(...values),
    max = Math.max(...values);
  const path = valid
    .map(
      (p, i) =>
        (i ? "L" : "M") +
        (2 + (496 * (p.t - first.t)) / Math.max(1, last.t - first.t)) +
        " " +
        (min === max ? 36 : 66 - (60 * (p.v - min)) / (max - min)),
    )
    .join(" ");
  return (
    <div className="sensorHistory">
      <h3>{tr("История")}</h3>
      <svg
        viewBox="0 0 500 72"
        preserveAspectRatio="none"
        aria-label={tr("Изменение показаний")}
        role="img"
      >
        <path
          d={path}
          vectorEffect="non-scaling-stroke"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>
      <div>
        <small>
          {date(first.t)} {first.v}
          {unit}
        </small>
        <small>
          {date(last.t)} {last.v}
          {unit}
        </small>
      </div>
    </div>
  );
}
export function Temperature({
  sensor,
  close,
  monitor,
}: {
  sensor: Track & { value?: number | null; source?: string };
  close: () => void;
  monitor: MonitorController;
}) {
  const { key, name, history, value, source } = sensor;
  const { opts, change } = monitor;
  const threshold = key ? opts.thresholds[key] : undefined;
  return (
    <Sheet title={name} close={close} wide>
      <div className="line">
        <span className="text">
          <b>{tr("Температура")}</b>
          <small>{source || "Windows"}</small>
        </span>
        <b>{thermal(value)}</b>
      </div>
      {key && source !== "Windows Storage" && (
        <div className="line">
          <span className="text">
            <b>{tr("Порог предупреждения")}</b>
            <small>
              {tr("Укажите значение для своей модели по данным производителя.")}
            </small>
          </span>
          <Select
            label={tr("Порог предупреждения")}
            value={String(threshold ?? 0)}
            change={(v) => {
              const thresholds = { ...opts.thresholds };
              if (Number(v)) thresholds[key] = Number(v);
              else delete thresholds[key];
              void change({ thresholds });
            }}
            options={Object.fromEntries(
              [0, ...Array.from({ length: 96 }, (_, i) => i + 30)].map((v) => [
                String(v),
                v ? v + " °C" : tr("Отключено"),
              ]),
            )}
          />
        </div>
      )}
      {threshold &&
        (!opts.enabled ||
          !opts.sensorWatch ||
          !opts.channels.includes("temperature")) && (
          <p>
            {tr(
              "Для предупреждений включите монитор, историю датчиков и оповещения о температуре.",
            )}
          </p>
        )}
      <History unit=" °C" points={history} />
    </Sheet>
  );
}
export function Cells({
  batteries,
  checked,
}: {
  batteries: Battery[];
  checked?: number;
}) {
  const [battery, show] = useState<Battery>();
  function capacity(n?: number, relative = false) {
    return n == null
      ? tr("Нет данных")
      : n.toLocaleString(locale()) + (relative ? "" : tr(" мВтч"));
  }
  return (
    <>
      {batteries.map((b, i) => (
        <button
          className="line sensorRow"
          onClick={() => show(b)}
          key={b.key || i}
        >
          <BatteryCharging size={20} />
          <span className="text">
            <b>
              {b.name || tr("Батарея")}{" "}
              {batteries.length > 1 && (
                <span className="quantity">{i + 1}</span>
              )}
            </b>
            <small>
              {b.cycles != null
                ? tr("Циклы зарядки") + " " + b.cycles
                : tr("Число циклов неизвестно")}
            </small>
          </span>
          <b>
            {b.health != null
              ? tr("Ёмкость батареи") + "  " + pct(b.health)
              : tr("Нет данных")}
          </b>
          <ChevronRight size={16} />
        </button>
      ))}
      {battery && (
        <Sheet
          title={battery.name || tr("Батарея")}
          close={() => show(undefined)}
          wide
        >
          <small>
            {tr("Данные контроллера батареи")} {checked ? date(checked) : ""}
          </small>
          {[
            [
              tr("Заводская ёмкость"),
              capacity(battery.design, battery.relative),
            ],
            [
              tr("Полная ёмкость сейчас"),
              capacity(battery.full, battery.relative),
            ],
            [
              tr("Ёмкость батареи"),
              battery.health == null ? tr("Нет данных") : pct(battery.health),
            ],
            [tr("Циклы зарядки"), battery.cycles ?? tr("Нет данных")],
            [tr("Температура"), thermal(battery.temp)],
            [
              tr("До полной зарядки"),
              battery.chargeMinutes == null
                ? tr("Нет данных")
                : battery.chargeMinutes + " " + tr("мин"),
            ],
          ].map(([label, v]) => (
            <div className="line sensorDatum" key={label}>
              <small>{label}</small>
              <b>{v}</b>
            </div>
          ))}
          {battery.relative && (
            <p>{tr("Контроллер передаёт ёмкость в относительных единицах.")}</p>
          )}
          <p>
            {tr(
              "Состояние определяется по отношению полной ёмкости к заводской. Время зарядки показывается только по оценке контроллера.",
            )}
          </p>
          <History points={battery.history} unit="%" />
        </Sheet>
      )}
    </>
  );
}
export function Accessories({
  monitor,
  updates,
}: {
  monitor: MonitorController;
  updates?: Devices;
}) {
  const [data, set] = useState<Devices>(),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const types: Record<string, string> = {
    bluetooth: "Bluetooth",
    usb: "USB",
    portable: tr("Переносное устройство"),
  };
  async function load() {
    wait(true);
    warn("");
    try {
      set(await call<Devices>("peripherals_info"));
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (updates) set(updates);
  }, [updates]);
  const devices = [...(data?.items ?? [])].sort(
    (a, b) =>
      (a.level ?? 101) - (b.level ?? 101) ||
      a.name.localeCompare(b.name, locale()),
  );
  return (
    <>
      <div className="line">
        <Plug size={20} />
        <div className="text">
          <b>{tr("Подключённые устройства")}</b>
          <small>
            {data
              ? date(data.checked)
              : tr("USB, Bluetooth и переносные устройства")}
          </small>
        </div>
        <button className="soft" disabled={busy} onClick={load}>
          <RefreshCw size={16} className={busy ? "spin" : ""} />
          {busy
            ? tr("Чтение…")
            : data
              ? tr("Обновить")
              : tr("Показать устройства")}
        </button>
      </div>
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
      {data && devices.length === 0 && (
        <p>{tr("Windows не передала список подключённых устройств.")}</p>
      )}
      {data?.partial && <p>{tr("Неполный результат")}</p>}
      {devices.map((d) => (
        <div className="line peripheral" key={d.key}>
          <span className="text">
            <b>{d.name || d.category || tr("Устройство")}</b>
            <small>
              {types[d.kind]}{" "}
              {d.connected == null
                ? tr("Подключение не подтверждено")
                : d.state === "OK"
                  ? tr("Подключено")
                  : tr("Состояние неизвестно")}
            </small>
          </span>
          <small>{tr("Заряд")}</small>
          <b
            className={
              d.connected === true && d.level != null && d.level <= 20
                ? "lowSpace"
                : ""
            }
          >
            {d.level == null ? tr("Нет данных") : pct(d.level)}
          </b>
        </div>
      ))}
      {devices.length > 0 && monitor.opts.channels.includes("accessory") && (
        <p>
          {tr(
            "Предупреждения доступны только при подтверждённом подключении и известном заряде.",
          )}
        </p>
      )}
    </>
  );
}
