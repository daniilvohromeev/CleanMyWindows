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
  const [picked, inspect] = useState<number>();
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
  const active = Math.min(picked ?? valid.length - 1, valid.length - 1);
  const position = (p: Point) =>
    2 + (496 * (p.t - first.t)) / Math.max(1, last.t - first.t);
  const point = valid[active];
  const current = point.v.toLocaleString(locale()) + unit;
  const path = valid
    .map(
      (p, i) =>
        (i ? "L" : "M") +
        position(p) +
        " " +
        (min === max ? 36 : 66 - (60 * (p.v - min)) / (max - min)),
    )
    .join(" ");
  return (
    <div className="sensorHistory">
      <div className="readingHeader">
        <h3>{tr("История")}</h3>
        {picked != null ? (
          <span>
            <small>{date(point.t)}</small>
            <b>{current}</b>
          </span>
        ) : (
          min !== max && (
            <span>
              <small>{tr("Максимум")}</small>
              <b>
                {max.toLocaleString(locale())}
                {unit}
              </b>
            </span>
          )
        )}
      </div>
      <div
        className="readingCursor"
        role="slider"
        aria-label={tr("Изменение показаний")}
        tabIndex={0}
        aria-valuemin={1}
        aria-valuenow={active + 1}
        aria-valuemax={valid.length}
        aria-valuetext={date(point.t) + "  " + current}
        onKeyDown={(e) => {
          const next = (
            {
              ArrowLeft: active - 1,
              ArrowDown: active - 1,
              ArrowRight: active + 1,
              ArrowUp: active + 1,
              Home: 0,
              End: valid.length - 1,
              PageUp: active + 10,
              PageDown: active - 10,
            } as Record<string, number>
          )[e.key];
          if (next == null) return;
          e.preventDefault();
          inspect(Math.max(0, Math.min(valid.length - 1, next)));
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const x = ((e.clientX - box.left) * 500) / box.width;
          let nearest = 0;
          for (let i = 1; i < valid.length; i++)
            if (
              Math.abs(x - position(valid[i])) <
              Math.abs(x - position(valid[nearest]))
            )
              nearest = i;
          inspect(nearest);
        }}
        onPointerLeave={(e) => {
          if (!e.currentTarget.matches(":focus-visible")) inspect(undefined);
        }}
        onBlur={() => inspect(undefined)}
      >
        <svg viewBox="0 0 500 72" preserveAspectRatio="none" aria-hidden="true">
          {picked != null && (
            <line
              x1={position(point)}
              y1="0"
              x2={position(point)}
              y2="72"
              vectorEffect="non-scaling-stroke"
              stroke="currentColor"
              opacity=".65"
            />
          )}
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
      </div>
      <div className="readingBounds">
        <small>
          {date(first.t)}{" "}
          <b>
            {first.v.toLocaleString(locale())}
            {unit}
          </b>
        </small>
        <small>
          {date(last.t)}{" "}
          <b>
            {last.v.toLocaleString(locale())}
            {unit}
          </b>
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
      {key && (value != null || threshold != null) && (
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
