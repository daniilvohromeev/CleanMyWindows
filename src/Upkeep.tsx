import { useEffect, useMemo, useRef, useState } from "react";
import { call, date, size, type Info, type Report } from "./api";
import type { Operation } from "./activity";
import { tr, historyTitle } from "./i18n";
import { RefreshCw, ArrowUpRight } from "./Glyphs";
import { Sheet } from "./Safety";
import { ScrollBox } from "./Controls";
import { candidates } from "./plan";

type Job = {
  id: string;
  state: string;
  name: string;
  last?: number;
  result?: number;
};
type Status = { search: string; tasks: Job[] };
type Savings = {
  groups: Record<string, Record<string, number>>;
  skipped: number;
};
const week = 7 * 86400000;
const timerKey = "cmw.weekly.defer";
function readTimers(): Record<string, number> {
  try {
    const saved = JSON.parse(localStorage.getItem(timerKey) ?? "{}");
    return Object.fromEntries(
      Object.entries(saved).filter(
        ([, t]) =>
          Number.isFinite(t) &&
          Number(t) > Date.now() &&
          Number(t) <= Date.now() + week,
      ),
    ) as Record<string, number>;
  } catch {
    return {};
  }
}
const statusText = (key: string) =>
  (
    ({
      Running: tr("Работает"),
      Ready: tr("Готово к запуску"),
      Disabled: tr("Отключено"),
      Stopped: tr("Остановлено"),
      Queued: tr("В очереди"),
      Paused: tr("Пауза"),
    }) as Record<string, string>
  )[key] ?? tr("Нет данных");
export function Upkeep({
  history,
  sys,
  report,
  open,
  launch,
}: {
  history: Operation[];
  sys?: Info;
  report?: Report;
  open: (key: string) => void;
  launch: (target: string) => void;
}) {
  const [status, set] = useState<Status>(),
    [storage, estimate] = useState<Savings>(),
    [pending, wait] = useState(false),
    [error, warn] = useState(""),
    [indexing, explain] = useState(false),
    [deferred, later] = useState(readTimers),
    [delays, show] = useState(false);
  const ticket = useRef(0);
  const ids = useMemo(
    () =>
      [
        ...candidates(report?.files ?? [], "clean"),
        ...candidates(report?.files ?? [], "privacy"),
      ].map((r) => r.id),
    [report],
  );
  async function check() {
    const n = ++ticket.current;
    wait(true);
    warn("");
    set(undefined);
    estimate(undefined);
    const results = await Promise.allSettled([
      call<Status>("upkeep_status"),
      ids.length
        ? call<Savings>("upkeep_space", { ids })
        : Promise.resolve({ groups: {}, skipped: 0 }),
    ]);
    if (ticket.current !== n) return;
    const [overview, space] = results;
    if (overview.status === "fulfilled") set(overview.value);
    if (space.status === "fulfilled") estimate(space.value);
    warn(
      results
        .flatMap((r) => (r.status === "rejected" ? [String(r.reason)] : []))
        .join(" "),
    );
    wait(false);
  }
  useEffect(() => {
    void check();
    return () => {
      ticket.current++;
    };
  }, [ids]);
  function postpone(id: string, reset = false) {
    const next = { ...deferred };
    if (reset) delete next[id];
    else next[id] = Date.now() + week;
    later(next);
    try {
      localStorage.setItem(timerKey, JSON.stringify(next));
    } catch {
      warn(tr("Пропуск сохранён до закрытия страницы."));
    }
  }
  const last = (titles: string[]) =>
    history.find(
      (e) =>
        titles.includes(historyTitle(e.title)) &&
        !(
          e.rows?.length &&
          e.rows.every((r) =>
            ["unavailable", "changed", "unconfirmed", "denied"].includes(
              r.status,
            ),
          )
        ),
    )?.t;
  const smart = last([tr("Умная проверка")]);
  const plans = [
    {
      id: "smart",
      label: tr("Умная проверка"),
      t: smart,
      reason: tr("Проверить файлы и программы"),
      available: true,
    },
    {
      id: "startup",
      label: tr("Автозагрузка"),
      t: last([tr("Автозагрузка")]),
      reason:
        tr("Записи без файла запуска") + "  " + (sys?.broken?.length ?? 0),
      available: !!sys?.broken?.length,
    },
    {
      id: "bins",
      label: tr("Корзина Windows"),
      t: last([tr("Корзина Windows")]),
      reason: tr("Проверить содержимое") + "  " + size(report?.recycle ?? 0),
      available: !!report?.recycle,
    },
  ].filter(
    (item) => item.available && (!item.t || Date.now() - item.t >= week),
  );
  const postponed = plans.filter((item) => deferred[item.id] > Date.now());
  const today = plans.filter((item) => !postponed.includes(item));
  const labels: Record<string, string> = {
    drives: tr("Оптимизация дисков"),
    components: tr("Очистка компонентов Windows"),
    cleanup: tr("Очистка диска"),
    clean: tr("Временные файлы"),
    privacy: tr("Кэш браузеров"),
  };
  const search = status?.search ?? "unknown";
  const count = Object.values(storage?.groups ?? {}).reduce(
    (sum, g) => sum + Object.values(g).reduce((n, b) => n + b, 0),
    0,
  );
  const measured = history.find((e) => e.volumes?.length);
  return (
    <>
      <div className="tools">
        <h3 className="privacyHeading">{tr("Рекомендации на неделю")}</h3>
        {!!postponed.length && (
          <button
            className="link"
            style={{ marginLeft: "auto", alignSelf: "center" }}
            onClick={() => show(!delays)}
          >
            {delays ? tr("Скрыть отложенные") : tr("Отложенные")}
            <span className="quantity">{postponed.length}</span>
          </button>
        )}
        <button
          className="soft iconKey"
          aria-label={tr("Обновить список")}
          onClick={check}
          disabled={pending}
        >
          <RefreshCw size={17} className={pending ? "spin" : ""} />
        </button>
      </div>
      <ScrollBox label={tr("Обслуживание")}>
        {!today.length && (
          <p>{tr("Сейчас дополнительных действий не требуется.")}</p>
        )}
        {plans.map((item) => {
          const skip = postponed.includes(item);
          if (skip && !delays) return null;
          return (
            <div key={item.id} className="line upkeepTask">
              <span className="text">
                <b>{item.label}</b>
                <small>{item.reason}</small>
              </span>
              <small>
                {skip
                  ? tr("Вернётся") + " " + date(deferred[item.id])
                  : item.t
                    ? tr("Выполнено") + " " + date(item.t)
                    : tr("Нет записи в истории")}
              </small>
              <button className="link" onClick={() => postpone(item.id, skip)}>
                {skip ? tr("Вернуть") : tr("Пропустить")}
              </button>
              <button className="soft" onClick={() => open(item.id)}>
                {tr("Открыть")}
              </button>
            </div>
          );
        })}
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
        <h3>
          {tr("Сколько места можно освободить")}
          {count > 0 && <b>{size(count)}</b>}
        </h3>
        {!ids.length ? (
          <div className="line">
            <span className="text">
              <small>{tr("Проверка покажет доступные временные файлы.")}</small>
            </span>
            <button className="soft" onClick={() => open("clean")}>
              {tr("К очистке")}
            </button>
          </div>
        ) : pending ? (
          <p>{tr("Получаем сведения…")}</p>
        ) : (
          <>
            {Object.entries(storage?.groups ?? {}).map(([drive, g]) =>
              Object.entries(g).map(([kind, bytes]) => (
                <div className="line upkeepStorage" key={drive + kind}>
                  <span className="text">
                    <b>{labels[kind]}</b>
                    <small>
                      {tr("Диск ")}
                      {drive}
                    </small>
                  </span>
                  <b>{size(bytes)}</b>
                  <button className="soft" onClick={() => open(kind)}>
                    {tr("Посмотреть")}
                  </button>
                </div>
              )),
            )}
            <p>
              {tr(
                "Оценка по занятому месту. Файлы с жёсткими ссылками, защищённые и изменившиеся файлы исключены.",
              )}
            </p>
            {!!storage?.skipped && (
              <p>
                {tr("Пропущено ")}
                {storage.skipped}
              </p>
            )}
          </>
        )}
        {measured && (
          <>
            <h3>
              {tr("Последний замер")} <small>{date(measured.t)}</small>
            </h3>
            {measured.volumes!.map((v) => (
              <div className="line driveMeasure" key={v.drive}>
                <b>{v.drive}</b>
                <span>
                  {tr("Свободно до")} <b>{size(v.before)}</b>
                </span>
                <span>
                  {tr("После")} <b>{size(v.after)}</b>
                </span>
              </div>
            ))}
            <p>{tr("На разницу могут влиять другие программы.")}</p>
          </>
        )}
        <h3>{tr("По расписанию Windows")}</h3>
        {status?.tasks.map((job) => (
          <div key={job.id} className="line upkeepJob">
            <span className="text">
              <b>{labels[job.id] || job.name}</b>
              <small>{job.name}</small>
            </span>
            <span className="text">
              <b>{statusText(job.state)}</b>
              <small>
                {job.last
                  ? tr("Последний запуск") + " " + date(job.last)
                  : tr("Нет сведений о запуске")}
              </small>
            </span>
            {job.id !== "components" && job.state !== "unknown" && (
              <button
                className="link"
                onClick={() =>
                  launch(job.id === "drives" ? "optimize" : "storage")
                }
              >
                {job.id === "drives"
                  ? tr("Открыть в Windows")
                  : tr("Память Windows")}
                <ArrowUpRight size={16} />
              </button>
            )}
          </div>
        ))}
        <div className="line upkeepSearch">
          <span className="text">
            <b>{tr("Индекс поиска")}</b>
            <small>
              {search === "Disabled"
                ? tr("Служба Windows Search отключена")
                : "Windows Search  " + statusText(search)}
            </small>
          </span>
          {search === "Running" && (
            <button className="soft" onClick={() => explain(true)}>
              {tr("Как перестроить индекс")}
            </button>
          )}
        </div>
        <p>
          {tr(
            "Расписание задаёт Windows. Приложение не создаёт фоновых заданий.",
          )}
        </p>
      </ScrollBox>
      {indexing && (
        <Sheet
          title={tr("Перестройка индекса")}
          close={() => explain(false)}
          actions={
            <>
              <button className="soft" onClick={() => explain(false)}>
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                onClick={() => {
                  explain(false);
                  launch("indexing");
                }}
              >
                {tr("Открыть параметры индексации")}
                <ArrowUpRight size={16} />
              </button>
            </>
          }
        >
          <p>
            {tr(
              "Откройте «Дополнительно» в параметрах индексации Windows. Выберите «Перестроить», только если поиск перестал находить нужные файлы.",
            )}
          </p>
          <p>
            {tr(
              "Во время перестройки может возрасти нагрузка на диск и процессор. Результаты поиска временно будут неполными.",
            )}
          </p>
        </Sheet>
      )}
    </>
  );
}
