import { showLocation } from "./Locations";
import { HelpLink } from "./Help";
import { useEffect, useRef, useState } from "react";
import { call } from "./api";
import { tr, locale } from "./i18n";
import { Select, ScrollBox } from "./Controls";
import { Sheet, outcomeReason } from "./Safety";
import type { Detail } from "./activity";
import {
  Activity,
  Clock3,
  Database,
  Link2,
  LockKeyhole,
  Trash2,
  FolderOpen,
  RefreshCw,
  Search,
  SlidersHorizontal,
  ChevronRight,
} from "./Glyphs";

type Row = {
  id: string;
  name: string;
  source?: string;
  origin?: string;
  machine?: boolean;
  enabled?: boolean | null;
  editable?: boolean;
  status?: string;
  destination?: string;
  location?: string;
  restriction?: string;
  product?: string;
  publisher?: string;
  kind?: "task" | "service";
  path?: string;
  state?: string;
  start?: string;
  package?: string;
  service?: string;
  dependencies?: string[];
  dependents?: string[];
};
type Listing = {
  items: Row[];
  issues: string[];
  excluded?: Record<string, number>;
  controls?: boolean;
  packages?: boolean;
};
type Verb = "enable" | "disable" | "remove";
type Change = { rows: Row[]; verb: Verb };
type Props = {
  brokenOnly?: boolean;
  startup: boolean;
  refresh: () => void;
  record: (
    title: string,
    detail: string,
    amount?: number,
    items?: number,
    rows?: Detail[],
  ) => void;
};
const canEdit = (r: Row) =>
  r.kind
    ? r.kind === "task" && !!r.id && typeof r.enabled === "boolean"
    : !!r.editable && typeof r.enabled === "boolean";
const locationOf = (r: Row) => r.destination || r.path || tr(r.location || "");
const source = (id: string) =>
  id === "service" ? tr("Службы") : tr("Задания");
function stateOf(r: Row) {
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
  if (r.kind) return labels[r.state || "Unknown"] || tr("Неизвестно");
  return typeof r.enabled !== "boolean"
    ? tr("Неизвестно")
    : r.enabled
      ? tr("Включено")
      : tr("Отключено");
}
function secondary(r: Row) {
  if (r.kind) return locationOf(r);
  if (r.status === "missing") return tr("Файл запуска не найден");
  if (r.status === "disconnected") return tr("Диск недоступен");
  if (r.status === "unknown") return tr("Путь не проверен");
  return locationOf(r);
}
const verbOf = (verb: Verb) =>
  verb === "enable"
    ? tr("Включить")
    : verb === "disable"
      ? tr("Отключить")
      : tr("Убрать из автозагрузки");
function RowDetail({
  r,
  index,
  close,
}: {
  r: Row;
  index: number;
  close: () => void;
}) {
  const [error, warn] = useState("");
  const restriction =
    r.restriction === "machine"
      ? tr("Запись действует для всех пользователей.")
      : r.restriction === "protected"
        ? tr("Защищённая запись или исключение.")
        : tr("Принадлежность или состояние не подтверждены.");
  const field = (title: string, value?: string) =>
    value && (
      <div className="launchField">
        <small>{title}</small>
        <b className="selectable">{value}</b>
      </div>
    );
  async function open() {
    try {
      await showLocation(
        r.kind ? { kind: "background", index } : { kind: "startup", id: r.id },
      );
    } catch (e) {
      warn(String(e));
    }
  }
  const path = locationOf(r);
  return (
    <Sheet
      title={r.name}
      close={close}
      actions={
        <>
          {!!(r.kind || r.status === "present") && (
            <button className="soft" onClick={open}>
              <FolderOpen size={16} />
              {tr("Открыть папку")}
            </button>
          )}
          <button className="soft" onClick={close}>
            {tr("Готово")}
          </button>
        </>
      }
    >
      {field(tr("Состояние"), stateOf(r))}
      {field(
        tr("Источник"),
        r.kind === "service"
          ? r.service === r.name
            ? undefined
            : r.service
          : r.kind === "task"
            ? r.start
            : tr(r.source || ""),
      )}
      {field(
        tr("Связанная программа"),
        r.product || r.package || tr("Не удалось определить"),
      )}
      {field(tr("Издатель"), r.publisher)}
      {field(tr("Файл запуска"), path)}
      {r.location && path !== r.location && field(tr("Ярлык"), r.location)}
      {r.kind === "service" && (
        <>
          {field(
            tr("Тип запуска службы"),
            (
              {
                Manual: tr("Вручную"),
                Auto: tr("Автоматически"),
                Disabled: tr("Отключено"),
              } as Record<string, string>
            )[r.start || ""] || r.start,
          )}
          {field(
            tr("Требуются для работы"),
            r.dependencies
              ? r.dependencies.join(", ") || tr("Зависимостей нет")
              : tr("Нет данных"),
          )}
          {field(
            tr("Зависят от службы"),
            r.dependents
              ? r.dependents.join(", ") || tr("Других служб нет")
              : tr("Нет данных"),
          )}
          <p>
            {tr(
              "Остановка службы может прервать работу других программ. Изменения служб здесь недоступны.",
            )}
          </p>
        </>
      )}
      {r.kind !== "service" && !canEdit(r) && (
        <p>
          {r.kind
            ? tr(
                "Доступны только личные задания с одним проверенным файлом запуска и обычными правами.",
              )
            : restriction}
        </p>
      )}
      {error && (
        <p role="alert" className="warn">
          {error}
        </p>
      )}
    </Sheet>
  );
}
export function LaunchItems({ startup, refresh, record, brokenOnly }: Props) {
  const [data, set] = useState<Listing>(),
    [query, search] = useState(""),
    [filter, pick] = useState(startup && brokenOnly ? "broken" : "all"),
    [owner, choose] = useState("all"),
    [from, group] = useState("all"),
    [order, sort] = useState("name"),
    [expanded, expand] = useState(false);
  const [selected, select] = useState(new Set<string>()),
    [loading, load] = useState(true),
    [error, warn] = useState(""),
    [detail, show] = useState<Row>(),
    [coverage, explain] = useState(false),
    [change, ask] = useState<Change>(),
    [busy, wait] = useState(false),
    [result, report] = useState<string[]>();
  const current = useRef(false);
  const name = startup ? tr("Автозагрузка") : tr("Фоновые элементы");
  async function scan() {
    if (current.current) return;
    current.current = true;
    load(true);
    warn("");
    try {
      const next = startup
        ? { items: await call<Row[]>("startup_list"), issues: [] }
        : await call<Listing>("background_items");
      const eligible = new Set(next.items.filter(canEdit).map((r) => r.id));
      select((prev) => new Set([...prev].filter((id) => eligible.has(id))));
      set(next);
    } catch (e) {
      set(undefined);
      select(new Set());
      warn(String(e));
    } finally {
      current.current = false;
      load(false);
    }
  }
  useEffect(() => {
    void scan();
  }, []);
  const list = data?.items ?? [];
  const rows = list
    .filter((r) => {
      if (
        ![
          r.name,
          r.product,
          r.publisher,
          r.package,
          r.service,
          r.start,
          tr(r.source || ""),
          locationOf(r),
          stateOf(r),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      )
        return false;
      if (!startup)
        return (
          filter === "all" ||
          filter === r.kind ||
          (filter === "editable" && canEdit(r))
        );
      if (owner !== "all" && r.machine !== (owner === "machine")) return false;
      if (from !== "all" && r.origin !== from) return false;
      return (
        filter === "all" ||
        (filter === "enabled" && r.enabled === true) ||
        (filter === "disabled" && r.enabled === false) ||
        (filter === "broken" && r.status === "missing") ||
        (filter === "unknown" &&
          ["disconnected", "unknown"].includes(r.status || ""))
      );
    })
    .sort((a, b) => {
      const alpha = a.name.localeCompare(b.name, locale());
      if (order === "source")
        return (a.source || "").localeCompare(b.source || "") || alpha;
      if (order === "state")
        return Number(!!b.enabled) - Number(!!a.enabled) || alpha;
      return order === "reverse" ? -alpha : alpha;
    });
  const chosen = list.filter((r) => canEdit(r) && selected.has(r.id));
  const reversible = rows.filter(canEdit);
  const marked = reversible.filter((r) => selected.has(r.id)).length;
  const disable = chosen.filter((r) => r.enabled),
    enable = chosen.filter((r) => !r.enabled);
  function toggle(items: Row[], on: boolean) {
    select((old) => {
      const next = new Set(old);
      for (const r of items) {
        if (on && canEdit(r)) next.add(r.id);
        else next.delete(r.id);
      }
      return next;
    });
  }
  const action = (verb: Verb, items: Row[]) => {
    report(undefined);
    ask({ verb, rows: items });
  };
  async function apply(request: Change) {
    wait(true);
    const { rows, verb } = request;
    const outcome: string[] = [];
    const details: Detail[] = [];
    function append(text: string, status: string) {
      outcome.push(text);
      details.push({ kind: startup ? "startup" : "task", bytes: 0, status });
    }
    try {
      if (startup) {
        for (const row of rows) {
          try {
            await call("startup_change", { id: row.id, action: verb });
            append(tr("Выполнено"), "ok");
          } catch (e) {
            append(String(e), "unconfirmed");
          }
        }
      } else {
        const answers = await call<Record<string, string>>(
          "background_change",
          { ids: rows.map((r) => r.id), enable: verb === "enable" },
        );
        for (const r of rows) {
          const status = answers[r.id] || "unconfirmed";
          append(
            status === "ok"
              ? tr("Выполнено")
              : status === "changed"
                ? tr("Задание изменилось")
                : status === "unconfirmed"
                  ? tr("Завершение не подтверждено")
                  : outcomeReason(status),
            status,
          );
        }
      }
    } catch (e) {
      for (let i = details.length; i < rows.length; i++)
        append(String(e), "unconfirmed");
    }
    const ok = details.filter((d) => d.status === "ok").length;
    record(
      name,
      verbOf(verb) + "  " + ok + tr(" из ") + rows.length,
      0,
      0,
      details,
    );
    toggle(rows, false);
    if (startup) refresh();
    await scan();
    wait(false);
    if (startup && rows.length === 1 && ok === 1) ask(undefined);
    else report(outcome);
  }
  const hint = startup ? tr("Найти запись") : tr("Имя или путь");
  const visiblePicked = chosen.filter((r) => rows.includes(r));
  const statusOptions: Record<string, string> = startup
    ? {
        all: tr("Все состояния"),
        enabled: tr("Включено"),
        disabled: tr("Отключено"),
        broken: tr("Сломанные"),
        unknown: tr("Не проверены"),
      }
    : {
        all: tr("Все типы"),
        service: source("service"),
        task: source("task"),
        editable: tr("Мои задания"),
      };
  const filtersOn = owner !== "all" || from !== "all" || order !== "name";
  const close = () => {
    ask(undefined);
    report(undefined);
  };
  return (
    <>
      <div className="tools launchTools">
        <label>
          <input
            type="checkbox"
            ref={(el) => {
              if (el)
                el.indeterminate = marked > 0 && marked < reversible.length;
            }}
            checked={marked > 0 && marked === reversible.length}
            disabled={loading || !reversible.length}
            onChange={(e) => toggle(reversible, e.target.checked)}
            aria-label={tr("Выбрать доступные записи")}
          />
          {startup ? tr("Записи входа") : tr("Фоновые элементы")}
          {data && <span className="quantity">{rows.length}</span>}
        </label>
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
          label={startup ? tr("Состояние") : tr("Тип запуска")}
          options={statusOptions}
          value={filter}
          change={pick}
        />
        {startup && (
          <button
            className={"soft iconKey" + (filtersOn || expanded ? " on" : "")}
            aria-expanded={expanded}
            aria-label={tr("Отбор и сортировка")}
            title={tr("Отбор и сортировка")}
            onClick={() => expand(!expanded)}
          >
            <SlidersHorizontal size={17} />
          </button>
        )}
        <button
          className="soft iconKey"
          aria-label={tr("Обновить список")}
          disabled={loading}
          onClick={scan}
        >
          <RefreshCw size={17} className={loading ? "spin" : ""} />
        </button>
      </div>
      {expanded && (
        <div className="tools launchFilters">
          <Select
            label={tr("Область запуска")}
            value={owner}
            change={choose}
            options={{
              all: tr("Все владельцы"),
              personal: tr("Мой профиль"),
              machine: tr("Все пользователи"),
            }}
          />
          <Select
            label={tr("Источник")}
            value={from}
            change={group}
            options={{
              all: tr("Все источники"),
              Run: "Run",
              Run32: "Run32",
              Ярлык: tr("Ярлык"),
            }}
          />
          <Select
            label={tr("Сортировка")}
            value={order}
            change={sort}
            options={{
              name: tr("По имени"),
              reverse: tr("В обратном порядке"),
              state: tr("Сначала включённые"),
              source: tr("По источнику"),
            }}
          />
          <button
            className="link"
            onClick={() => {
              choose("all");
              group("all");
              sort("name");
              pick("all");
              search("");
            }}
          >
            {tr("Сбросить")}
          </button>
        </div>
      )}
      {error && (
        <small role="alert" className="warn">
          {error} <HelpLink />
        </small>
      )}
      {!!data?.issues.length && (
        <small role="status">
          {tr("Нет доступа к разделам") +
            " " +
            data.issues.map(source).join(", ")}
        </small>
      )}
      <ScrollBox label={startup ? tr("Записи входа") : tr("Службы и задания")}>
        {!rows.length && (
          <div className="empty" role="status">
            {loading
              ? tr("Получаем сведения…")
              : error
                ? tr("Попробуйте обновить список")
                : tr("Нет записей")}
          </div>
        )}
        {rows.map((r) => {
          const edit = canEdit(r);
          const verb = r.enabled ? "disable" : "enable";
          const Icon = startup
            ? r.origin === "Ярлык"
              ? Link2
              : Database
            : r.kind === "task"
              ? Clock3
              : Activity;
          return (
            <div
              key={r.id || list.indexOf(r)}
              className={
                "line bulkRow launchItem " + (startup ? "loginRow" : "bgItem")
              }
            >
              <input
                type="checkbox"
                checked={edit && selected.has(r.id)}
                disabled={loading || !edit}
                aria-label={r.name}
                onChange={(e) => toggle([r], e.target.checked)}
              />
              <span
                title={r.kind ? source(r.kind) : tr(r.origin || "")}
                className="launchIcon"
              >
                <Icon size={20} />
              </span>
              <button
                className="text launchDetail"
                aria-label={tr("Подробнее") + " " + r.name}
                onClick={() => show(r)}
                title={locationOf(r)}
              >
                <b>{r.name}</b>
                <small>{secondary(r)}</small>
              </button>
              {!startup && <small>{source(r.kind!)}</small>}
              <span className="launchState">{stateOf(r)}</span>
              {edit ? (
                <button
                  className="soft launchChange"
                  disabled={loading}
                  onClick={() => action(verb, [r])}
                >
                  {verbOf(verb)}
                </button>
              ) : (
                <span className="readonly">
                  <LockKeyhole size={15} />
                  {tr("Только чтение")}
                </span>
              )}
              {startup && edit ? (
                <button
                  className="plain"
                  aria-label={tr("Убрать ") + r.name}
                  title={tr("Убрать из автозагрузки")}
                  disabled={loading}
                  onClick={() => action("remove", [r])}
                >
                  <Trash2 size={17} />
                </button>
              ) : (
                <button
                  className="plain"
                  onClick={() => show(r)}
                  aria-label={tr("Сведения") + " " + r.name}
                  title={tr("Подробнее")}
                >
                  <ChevronRight size={17} />
                </button>
              )}
            </div>
          );
        })}
      </ScrollBox>
      {chosen.length ? (
        <footer className="launchFooter">
          <div>
            <b>
              {tr("Выбрано")} <span className="quantity">{chosen.length}</span>
            </b>
            {visiblePicked.length < chosen.length && (
              <small>
                {tr("Скрыто фильтром")}{" "}
                <span className="quantity">
                  {chosen.length - visiblePicked.length}
                </span>
              </small>
            )}
            <button className="link" onClick={() => select(new Set())}>
              {tr("Снять выбор")}
            </button>
          </div>
          {enable.length > 0 && (
            <button
              className="soft"
              disabled={loading || enable.length > 100}
              onClick={() => action("enable", enable)}
            >
              {tr("Включить выбранные")}{" "}
              <span className="quantity">{enable.length}</span>
            </button>
          )}
          {disable.length > 0 && (
            <button
              className="soft accent"
              disabled={loading || disable.length > 100}
              onClick={() => action("disable", disable)}
            >
              {tr("Отключить выбранные")}{" "}
              <span className="quantity">{disable.length}</span>
            </button>
          )}
        </footer>
      ) : (
        <div className="tools launchNote">
          <small>
            {startup
              ? tr(
                  "Личные записи можно отключить и вернуть. Выберите имя для просмотра источника.",
                )
              : tr(
                  "Управляйте личными заданиями. Для служб доступны сведения о зависимостях.",
                )}
          </small>
          {!startup && (
            <button className="link" onClick={() => explain(true)}>
              {tr("Охват проверки")}
            </button>
          )}
        </div>
      )}
      {(disable.length > 100 || enable.length > 100) && (
        <small role="alert">
          {tr("За один раз можно изменить до 100 записей.")}
        </small>
      )}
      {detail && (
        <RowDetail
          r={detail}
          index={list.indexOf(detail)}
          close={() => show(undefined)}
        />
      )}
      {coverage && (
        <Sheet title={tr("Охват проверки")} close={() => explain(false)}>
          <p>
            {tr(
              "Показываем службы и задания с локальным EXE вне папки Windows. Не включаем задания Microsoft и действия без понятного пути. У задания может быть несколько действий.",
            )}
          </p>
          {["service", "task"].map((kind) => (
            <div className="line" key={kind}>
              <span className="text">
                <b>{source(kind)}</b>
                <small>
                  {data?.issues.includes(kind)
                    ? tr("Источник недоступен")
                    : tr("Не входят в список") +
                      "  " +
                      (data?.excluded?.[kind] ?? "—")}
                </small>
              </span>
              <b>
                {data?.issues.includes(kind)
                  ? "—"
                  : list.filter((r) => r.kind === kind).length}
              </b>
            </div>
          ))}
          {data?.packages === false && (
            <p>{tr("Связи с пакетами Microsoft Store недоступны.")}</p>
          )}
          {data?.controls === false && (
            <p>{tr("Windows не предоставила доступ к изменению заданий.")}</p>
          )}
          <p>
            {tr(
              "Изменить можно только состояние личного задания с обычными правами и одним проверенным файлом. Новые задачи не создаются.",
            )}
          </p>
        </Sheet>
      )}
      {change && (
        <Sheet
          title={result ? tr("Результат изменений") : verbOf(change.verb) + "?"}
          close={close}
          busy={busy}
          actions={
            result ? undefined : (
              <>
                <button className="soft" disabled={busy} onClick={close}>
                  {tr("Отмена")}
                </button>
                <button
                  className={
                    "soft " + (change.verb === "remove" ? "danger" : "accent")
                  }
                  disabled={busy}
                  onClick={() => apply(change)}
                >
                  {busy ? tr("Применяем…") : verbOf(change.verb)}
                </button>
              </>
            )
          }
        >
          {!result && (
            <p>
              {change.verb === "remove"
                ? tr(
                    "Будет удалена только запись запуска или ярлык. Сама программа останется на компьютере. Отменить удаление записи нельзя.",
                  )
                : startup
                  ? tr(
                      "Изменение вступит в силу при следующем входе в Windows.",
                    )
                  : tr(
                      "Изменится состояние выбранных заданий планировщика. Запускать или останавливать программы не будем. Состояние можно вернуть здесь.",
                    )}
            </p>
          )}
          {!result && change.rows.some((r) => !rows.includes(r)) && (
            <p className="warn">
              {tr(
                "Часть выбранных записей скрыта фильтром. Проверьте весь список.",
              )}
            </p>
          )}
          {change.rows.map((r, i) => (
            <div className="line launchReview" key={r.id}>
              <span className="text">
                <b>{r.name}</b>
                <small>{locationOf(r)}</small>
              </span>
              {result && <small>{result[i]}</small>}
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}
