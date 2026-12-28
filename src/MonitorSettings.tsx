import { Channels } from "./Notices";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Bell,
  History,
  HardDrive,
  Clock,
  Power,
  Trash2,
  PackageMinus,
  MemoryStick,
  ChevronRight,
  MonitorCog,
  Play,
  NotebookTabs,
  type Glyph,
} from "./Glyphs";
import { Select } from "./Controls";
import { Sheet } from "./Safety";
import { tr } from "./i18n";
import { call, size, preview, date } from "./api";
import type { MonitorController, Options } from "./monitoring";

export function MonitorSettings({
  monitor,
  notify,
  health,
  showWidget,
}: {
  monitor: MonitorController;
  notify: (msg: string) => void;
  health: () => void;
  showWidget: () => void;
}) {
  const { opts, change, pending, error } = monitor;
  type Login = { registered: boolean; available: boolean; enabled: boolean };
  const [login, status] = useState<Login>(),
    [consent, ask] = useState(false),
    [saving, working] = useState(false),
    [footprint, measured] = useState<[number, number]>();
  const loginTitle = tr("Запускать монитор при входе");
  useEffect(() => {
    if (!opts.enabled) {
      status(undefined);
      return;
    }
    let live = true;
    function inspect() {
      void call<Login>("monitor_login", { enabled: null })
        .then((v) => {
          if (live) status(v);
        })
        .catch((e) => {
          if (live) notify(String(e));
        });
      void call<[number, number] | null>("hidden_memory")
        .then((v) => {
          if (live && v) measured(v);
        })
        .catch(() => {});
    }
    inspect();
    window.addEventListener("focus", inspect);
    return () => {
      live = false;
      window.removeEventListener("focus", inspect);
    };
  }, [opts.enabled]);
  async function register(on: boolean) {
    working(true);
    warn("");
    try {
      status(await call<Login>("monitor_login", { enabled: on }));
      ask(false);
    } catch (e) {
      if (on) warn(String(e));
      else notify(String(e));
    } finally {
      working(false);
    }
  }
  const [channels, configure] = useState(false);
  const [clear, choose] = useState<"growth" | "observed" | "sensors">();
  const [waiting, busy] = useState(false);
  const [failed, warn] = useState("");
  const clearTitle =
    clear === "sensors"
      ? tr("Удалить историю датчиков?")
      : clear === "growth"
        ? tr("Удалить снимки дисков?")
        : tr("Забыть историю приложений?");
  async function forget() {
    busy(true);
    try {
      if (
        clear === "sensors" &&
        opts.sensorWatch &&
        !(await change({ sensorWatch: false }))
      )
        return;
      await call(
        clear === "sensors"
          ? "clear_readings"
          : clear === "growth"
            ? "clear_growth"
            : "clear_observed",
      );
      if (
        clear === "growth" &&
        opts.growth &&
        !(await change({ growth: false }))
      )
        return;
      if (
        clear === "observed" &&
        opts.observe &&
        !(await change({ observe: false }))
      )
        return;
      notify(tr("Локальная история удалена"));
      choose(undefined);
    } catch (e) {
      warn(String(e));
    } finally {
      busy(false);
    }
  }
  function row(I: Glyph, title: string, detail: string, control: ReactNode) {
    return (
      <div className="line">
        <I size={21} />
        <span className="text">
          <b>{title}</b>
          <small>{detail}</small>
        </span>
        {control}
      </div>
    );
  }
  function toggle(
    name: keyof Options,
    I: Glyph,
    title: string,
    detail: string,
    other?: ReactNode,
  ) {
    return row(
      I,
      title,
      detail,
      <>
        {other}
        <input
          role="switch"
          type="checkbox"
          aria-label={title}
          disabled={pending}
          checked={!!opts[name]}
          onChange={() => change({ [name]: !opts[name] })}
        />
      </>,
    );
  }
  function reset(what: "growth" | "observed" | "sensors", label: string) {
    return (
      <button
        className="plain"
        aria-label={label}
        title={label}
        disabled={pending}
        onClick={() => {
          warn("");
          choose(what);
        }}
      >
        <Trash2 size={17} />
      </button>
    );
  }
  const threshold = (
    k: "memoryPercent" | "freeGb",
    options: number[],
    suffix: string,
    label: string,
  ) => (
    <Select
      label={label}
      value={String(opts[k])}
      change={(v) => change({ [k]: Number(v) })}
      options={Object.fromEntries(options.map((v) => [v, v + suffix]))}
    />
  );
  return (
    <div className="monitorSettings">
      {toggle(
        "enabled",
        MonitorCog,
        tr("Монитор в трее"),
        tr("Левый клик по значку открывает виджет, правый — меню."),
      )}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {opts.enabled && (
        <>
          {row(
            Activity,
            tr("Состояние компьютера"),
            tr("Процессор, графика, память, сеть и диски"),
            <>
              <button
                className="soft"
                disabled={pending}
                onClick={() => {
                  if (preview) showWidget();
                  else
                    void call("monitor_show").catch((e) => notify(String(e)));
                }}
              >
                {tr("Показать виджет")}
              </button>
              <button className="link" onClick={health}>
                {tr("Открыть")}
                <ChevronRight size={16} />
              </button>
            </>,
          )}
          {toggle(
            "minimize",
            Power,
            tr("Оставлять в трее при закрытии"),
            tr(
              "Для полного выхода нажмите правой кнопкой на значок и выберите «Выйти»",
            ),
          )}
          {login &&
            row(
              Play,
              loginTitle,
              !login.available
                ? tr("Доступно в установленной версии Windows")
                : login.registered && !login.enabled
                  ? tr("Запуск монитора отключён в Windows")
                  : tr("При входе появится значок в трее без главного окна"),
              <input
                role="switch"
                type="checkbox"
                disabled={saving || pending || !login.available}
                checked={login.registered}
                aria-label={loginTitle}
                onChange={(e) => {
                  if (e.target.checked) {
                    warn("");
                    ask(true);
                  } else void register(false);
                }}
              />,
            )}
          {consent && (
            <Sheet
              title={loginTitle + "?"}
              busy={saving}
              close={() => ask(false)}
              actions={
                <>
                  <button
                    className="soft"
                    disabled={saving}
                    onClick={() => ask(false)}
                  >
                    {tr("Отмена")}
                  </button>
                  <button
                    className="soft accent"
                    disabled={saving}
                    onClick={() => register(true)}
                  >
                    {tr("Включить")}
                  </button>
                </>
              }
            >
              <p>
                {tr(
                  "Windows добавит в автозагрузку вашего профиля только установленный CleanMyWindows. Монитор можно выключить здесь. После отключения монитора запись удалится.",
                )}
              </p>
              {failed && (
                <p className="warn" role="alert">
                  {failed}
                </p>
              )}
            </Sheet>
          )}
          {footprint &&
            opts.minimize &&
            row(
              MemoryStick,
              tr("Память при скрытом окне"),
              tr("Рабочие наборы приложения и доступных процессов WebView2") +
                "  " +
                date(footprint[1]),
              <b>{size(footprint[0])}</b>,
            )}
          {toggle(
            "tips",
            Activity,
            tr("Совет в виджете"),
            tr(
              "Предлагать одно действие при нехватке памяти, места или заряда",
            ),
          )}
          {toggle(
            "notify",
            Bell,
            tr("Уведомления Windows"),
            opts.notify
              ? tr("Дублировать выбранные предупреждения в Windows")
              : tr("Сейчас сообщения доступны только в «Помощнике»"),
          )}
          {row(
            Bell,
            tr("Виды уведомлений"),
            tr("Диски, память, заряд и зависшие приложения"),
            <button className="soft" onClick={() => configure(true)}>
              {tr("Настроить")}
            </button>,
          )}
          {channels && (
            <Channels monitor={monitor} close={() => configure(false)} />
          )}
          {(opts.channels.includes("disk") ||
            opts.channels.includes("externalLow") ||
            opts.channels.includes("memory")) && (
            <>
              {row(
                HardDrive,
                tr("Мало места на диске"),
                tr("Если свободного места меньше порога на внутреннем диске"),
                threshold(
                  "freeGb",
                  [5, 10, 15, 20, 30, 50],
                  " " + tr("ГБ"),
                  tr("Порог диска"),
                ),
              )}
              {row(
                MemoryStick,
                tr("Загрузка памяти"),
                tr("При достижении этого уровня"),
                threshold(
                  "memoryPercent",
                  [75, 80, 85, 90, 95],
                  "%",
                  tr("Порог памяти"),
                ),
              )}
            </>
          )}
          {toggle(
            "remind",
            Clock,
            tr("Напоминать о проверке"),
            opts.remind
              ? tr("Следующее напоминание") + "  " + date(monitor.next)
              : tr("Напоминания после последней проверки"),
          )}
          {opts.remind &&
            row(
              Clock,
              tr("Период напоминания"),
              tr("Новая проверка переносит напоминание"),
              <Select
                label={tr("Период напоминания")}
                value={String(opts.reminderDays)}
                change={(v) => change({ reminderDays: Number(v) })}
                options={{
                  1: tr("Каждый день"),
                  3: tr("Каждые 3 дня"),
                  7: tr("Раз в неделю"),
                  14: tr("Каждые 2 недели"),
                  30: tr("Каждые 30 дней"),
                }}
              />,
            )}
          {toggle(
            "sensorWatch",
            Activity,
            tr("История датчиков"),
            tr(
              "Раз в 10 минут. До 288 замеров на датчик за 30 дней. Сохраняются только время, показание и отпечаток устройства.",
            ),
            reset("sensors", tr("Очистить историю датчиков")),
          )}
          {toggle(
            "removed",
            PackageMinus,
            tr("Замечать удалённые программы"),
            tr(
              "Сверять список каждые пять минут. После двух пропусков название останется в местной истории уведомлений до 30 дней.",
            ),
          )}
        </>
      )}
      {toggle(
        "growth",
        History,
        tr("История дисков"),
        tr(
          "После анализа хранить локально два снимка размеров папок для каждого источника",
        ),
        reset("growth", tr("Очистить снимки дисков")),
      )}
      {toggle(
        "observe",
        NotebookTabs,
        tr("Запоминать установленные программы"),
        tr(
          "Локальные отпечатки названий помогают находить остатки после удаления",
        ),
        reset("observed", tr("Очистить историю приложений")),
      )}
      {clear && (
        <Sheet
          title={clearTitle}
          busy={waiting}
          close={() => choose(undefined)}
          actions={
            <>
              <button
                className="soft"
                autoFocus
                disabled={waiting}
                onClick={() => choose(undefined)}
              >
                {tr("Отмена")}
              </button>
              <button
                className="soft danger"
                disabled={waiting}
                onClick={forget}
              >
                {tr("Очистить и выключить")}
              </button>
            </>
          }
        >
          <p>
            {clear === "sensors"
              ? tr(
                  "Показания датчиков будут удалены, а периодические измерения отключены.",
                )
              : clear === "growth"
                ? tr(
                    "Удалятся сохранённые пути и размеры папок. Сами папки останутся на диске.",
                  )
                : tr(
                    "Удалятся локальные отпечатки названий. Установленные приложения сохранятся.",
                  )}
          </p>
          {failed && <p className="warn">{failed}</p>}
        </Sheet>
      )}
    </div>
  );
}
