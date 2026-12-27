import { useState, type ReactNode } from "react";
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
  NotebookTabs,
  type LucideIcon,
} from "lucide-react";
import { Select } from "./Controls";
import { Sheet } from "./Safety";
import { tr } from "./i18n";
import { call, preview } from "./api";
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
  const [clear, choose] = useState<"growth" | "observed">();
  const [waiting, busy] = useState(false);
  const [failed, warn] = useState("");
  const clearTitle =
    clear === "growth"
      ? tr("Удалить снимки дисков?")
      : tr("Забыть историю приложений?");
  async function forget() {
    busy(true);
    try {
      await call(clear === "growth" ? "clear_growth" : "clear_observed");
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
  function row(
    I: LucideIcon,
    title: string,
    detail: string,
    control: ReactNode,
  ) {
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
    I: LucideIcon,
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
  function reset(what: "growth" | "observed", label: string) {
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
        tr("Сводка по клику на значок, пока приложение запущено"),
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
              {preview && (
                <button className="soft" onClick={showWidget}>
                  {tr("Показать виджет")}
                </button>
              )}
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
          {toggle(
            "notify",
            Bell,
            tr("Уведомления Windows"),
            tr("Предупреждать, если три замера подряд превышают пороги"),
          )}
          {opts.notify && (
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
            tr("Раз в неделю, пока приложение работает"),
          )}
          {toggle(
            "removed",
            PackageMinus,
            tr("Замечать удалённые программы"),
            tr(
              "Сравнивать списки программ раз в пять минут и предлагать поиск остатков",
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
            {clear === "growth"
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
