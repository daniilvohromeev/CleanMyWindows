import { useState } from "react";
import { Select } from "./Controls";
import { Sheet } from "./Safety";
import { date } from "./api";
import { tr } from "./i18n";
import { Activity, X } from "./Glyphs";
import { message, type MonitorController, type Notice } from "./monitoring";

function specific(key: string) {
  const labels: Record<string, string> = {
    memory: tr("Загрузка памяти"),
    disk: tr("Мало места на диске"),
    bin: tr("Заполнение корзины"),
    battery: tr("Низкий заряд компьютера"),
    accessory: tr("Низкий заряд аксессуаров"),
    hung: tr("Приложение не отвечает"),
    external: tr("Подключён внешний диск"),
    externalLow: tr("Мало места на внешнем диске"),
    driveHealth: tr("Проблемы с накопителем"),
    temperature: tr("Температура датчика"),
    remind: tr("Напоминать о проверке"),
    removed: tr("Замечать удалённые программы"),
  };
  return labels[key] || tr("Уведомления");
}
function target(n: Notice) {
  switch (n.kind) {
    case "hung":
      return n.target ? "process/" + n.target : "tasks";
    case "memory":
      return "tasks";
    case "battery":
      return "power";
    case "removed":
      return "leftovers";
    case "remind":
      return "smart";
    case "bin":
      return n.target ? "bins/" + n.target : "bins";
    case "external":
    case "externalLow":
    case "disk":
      return n.target ? "volume/" + n.target : "space";
    default:
      return "health";
  }
}
export function NoticeList({
  monitor,
  open,
}: {
  monitor: MonitorController;
  open: (key: string) => void;
}) {
  const [active, choose] = useState<Notice>();
  return (
    <>
      {monitor.notices.map((n) => (
        <div key={n.id || n.kind} className="line noticeLine">
          <Activity size={20} />
          <span className="text">
            <b>{message(n)}</b>
            <small>{date(n.timestamp)}</small>
          </span>
          {n.id && (
            <button className="link" onClick={() => choose(n)}>
              {tr("Отложить")}
            </button>
          )}
          <button className="link" onClick={() => open(target(n))}>
            {tr("Открыть")}
          </button>
          <button
            className="plain"
            aria-label={tr("Скрыть предупреждение")}
            onClick={() => monitor.dismiss(n)}
          >
            <X size={17} />
          </button>
        </div>
      ))}
      {active && (
        <Sheet
          title={tr("Отложить")}
          busy={monitor.pending}
          close={() => choose(undefined)}
        >
          <p>{message(active)}</p>
          <p>
            {tr(
              "Изменится только это предупреждение для выбранного источника. Вернуть его можно в настройках уведомлений.",
            )}
          </p>
          {[
            [1, tr("На сутки")],
            [7, tr("На неделю")],
            [0, tr("До включения вручную")],
          ].map(([days, label]) => (
            <button
              className="line alertChoice"
              disabled={monitor.pending}
              key={days}
              onClick={async () => {
                await monitor.snooze(active, Number(days));
                choose(undefined);
              }}
            >
              {label}
            </button>
          ))}
        </Sheet>
      )}
    </>
  );
}
export function Channels({
  monitor,
  close,
}: {
  monitor: MonitorController;
  close: () => void;
}) {
  const { opts, change, pending } = monitor;
  const quiet = Object.entries(opts.snoozed).filter(
    ([, until]) => until > Date.now(),
  );
  const info: Record<string, string> = {
    hung: tr("После трёх проверок окна"),
    bin: tr("Проверка по каждому диску"),
    externalLow: tr("Порог задаётся в настройках диска"),
    battery: tr("Заряд не выше 15% при работе от батареи"),
    accessory: tr(
      "До 20% у подключённого устройства. Проверка раз в пять минут.",
    ),
    temperature: tr("Выберите порог для датчика в разделе «Состояние ПК»."),
  };
  const muted = tr("Только в приложении");
  const update = (k: string, v: string) => {
    const channels = new Set(opts.channels),
      inApp = new Set(opts.inApp);
    if (v === "off") channels.delete(k);
    else channels.add(k);
    if (v === "local") inApp.add(k);
    else inApp.delete(k);
    void change({
      channels: [...channels],
      inApp: [...inApp],
      ...(k === "remind"
        ? { remind: v !== "off" }
        : k === "removed"
          ? { removed: v !== "off" }
          : {}),
    });
  };
  return (
    <Sheet title={tr("Виды уведомлений")} wide close={close} busy={pending}>
      <p>
        {opts.notify
          ? tr(
              "Выберите, какие события попадут в уведомления Windows. Все включённые события видны в «Помощнике».",
            )
          : tr(
              "Уведомления Windows выключены. Выбранные события будут видны в «Помощнике».",
            )}
      </p>
      {[
        "memory",
        "disk",
        "bin",
        "hung",
        "battery",
        "accessory",
        "external",
        "externalLow",
        ...(opts.sensorWatch ? ["driveHealth", "temperature"] : []),
        "remind",
        "removed",
      ].map((k) => {
        const enabled =
          k === "remind"
            ? opts.remind
            : k === "removed"
              ? opts.removed
              : opts.channels.includes(k);
        return (
          <div key={k} className="line monitorChannel">
            <div className="text">
              <b>{specific(k)}</b>
              {info[k] && <small>{info[k]}</small>}
            </div>
            {k === "bin" && enabled && (
              <Select
                label={tr("Порог корзины")}
                value={String(opts.binGb)}
                options={Object.fromEntries(
                  [1, 2, 5, 10, 20, 50].map((n) => [n, n + " " + tr("ГБ")]),
                )}
                change={(v) => change({ binGb: Number(v) })}
              />
            )}
            <Select
              label={specific(k)}
              value={
                !enabled
                  ? "off"
                  : !opts.notify || opts.inApp.includes(k)
                    ? "local"
                    : "both"
              }
              options={{
                off: tr("Отключено"),
                local: muted,
                ...(opts.notify ? { both: tr("Также в Windows") } : {}),
              }}
              change={(v) => update(k, v)}
            />
          </div>
        );
      })}
      {!!quiet.length && (
        <>
          <h3>{tr("Отложенные предупреждения")}</h3>
          {quiet.map(([id, until]) => (
            <div key={id} className="line">
              <span className="text">
                <b>{opts.mutedNames[id] || tr("Уведомления")}</b>
                <small>
                  {until === Number.MAX_SAFE_INTEGER
                    ? tr("До включения вручную")
                    : date(until)}
                </small>
              </span>
              <button
                className="link"
                disabled={pending}
                onClick={() => monitor.restore(id)}
              >
                {tr("Вернуть")}
              </button>
            </div>
          ))}
        </>
      )}
      {monitor.error && <p className="warn">{monitor.error}</p>}
    </Sheet>
  );
}
