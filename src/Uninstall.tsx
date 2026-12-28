import { FolderGlyph } from "./StorageArt";
import { tr } from "./i18n";
import { useEffect, useRef, useState } from "react";
import {
  ChevronRight,
  CheckCircle2,
  Link2,
  Database,
  LoaderCircle,
  Trash2,
  X,
} from "./Glyphs";
import {
  call,
  size,
  sum,
  type Trace,
  type Part,
  type RemovalLine,
  type AppReview,
  type Product,
  type RemovalResult,
} from "./api";
import { Sheet } from "./Safety";
import { Gem } from "./Scene";
import { Select, ScrollBox } from "./Controls";

type Phase =
  "loading" | "review" | "confirm" | "working" | "pending" | "done" | "error";

export function Uninstall({
  app,
  close,
  complete,
}: {
  app: Product;
  close: () => void;
  complete: (result: RemovalResult) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [plan, setPlan] = useState<AppReview>();
  const [result, setResult] = useState<RemovalResult>();
  const [selected, setSelected] = useState(new Set<string>());
  const [expanded, expand] = useState<string>();
  const [limit, setLimit] = useState(60);
  const [message, setMessage] = useState("");
  const [coverage, showCoverage] = useState(false);
  const working = phase === "working";
  const [view, setView] = useState(tr("Все"));
  const section = (g: AppReview["groups"][number]) =>
    /^HK(CU|LM)/.test(g.path)
      ? tr("Реестр")
      : [
            tr("Ярлык"),
            tr("Задание планировщика"),
            tr("Служба Windows"),
          ].includes(tr(g.kind))
        ? tr("Связи")
        : tr("Файлы");
  const visible = (plan?.groups || []).filter(
    (g) => view === tr("Все") || section(g) === view,
  );

  const has = (g: Trace, p: Part) => selected.has(g.id) || selected.has(p.id);
  const some = (g: Trace) =>
    selected.has(g.id) || !!g.parts?.some((p) => selected.has(p.id));
  const full = (g: Trace) =>
    selected.has(g.id) ||
    (!!g.parts?.length && g.parts.every((p) => selected.has(p.id)));
  const chosen =
    plan?.groups.filter(some).map((g) =>
      selected.has(g.id)
        ? g
        : {
            ...g,
            size: sum(g.parts!.filter((p) => selected.has(p.id))),
            details: g.details.filter((_, i) => selected.has(g.parts![i].id)),
          },
    ) ?? [];
  const all = visible.length > 0 && visible.every(full);
  function setGroups(groups: Trace[], value: boolean) {
    const s = new Set(selected);
    for (const g of groups) {
      for (const p of g.parts ?? []) s.delete(p.id);
      if (value) s.add(g.id);
      else s.delete(g.id);
    }
    setSelected(s);
  }
  function changeParts(g: Trace, parts: Part[], value: boolean) {
    const s = new Set(selected);
    if (s.delete(g.id)) for (const p of g.parts ?? []) s.add(p.id);
    for (const p of parts)
      if (value) s.add(p.id);
      else s.delete(p.id);
    setSelected(s);
  }
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    let disposed = false;
    call<AppReview>("app_review", { id: app.id })
      .then((p) => {
        if (disposed) return;
        setPlan(p);
        setSelected(new Set());
        setPhase("review");
      })
      .catch((e) => {
        if (!disposed) {
          setMessage(String(e));
          setPhase("error");
        }
      });
    return () => {
      disposed = true;
      el.close();
    };
  }, [app.id]);
  async function remove() {
    if (!plan || working) return;
    const verify = phase === "pending";
    setPhase("working");
    setMessage("");
    try {
      const response = await call<RemovalResult>("uninstall", {
        token: plan.token,
        ids: [...selected],
        verify,
      });
      if (response.pending) {
        setPhase("pending");
        if (verify)
          setMessage(
            tr(
              "Запись программы ещё есть в Windows. Связанные данные сохранены.",
            ),
          );
        return;
      }
      setLimit(60);
      setResult(response);
      setPhase("done");
      complete(response);
    } catch (e) {
      setMessage(String(e));
      setPhase("error");
    }
  }
  function dismiss() {
    if (!working) {
      if (phase === "confirm") setPhase("review");
      else close();
    }
  }
  return (
    <dialog
      ref={ref}
      className="uninstall"
      aria-labelledby="remove-title"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <div className="appHeading">
        <Gem name="apps" />
        <div className="text">
          <h2 id="remove-title" title={app.name}>
            {app.name}
          </h2>
          <small className="appMeta">
            {app.publisher && app.publisher !== app.name && (
              <span>{app.publisher}</span>
            )}
            {app.version && (
              <span>
                {tr("Версия")} {app.version}
              </span>
            )}
            {!!app.size && <span>{size(app.size)}</span>}
          </small>
        </div>
        {!working && (
          <button
            className="plain"
            aria-label={tr("Закрыть окно")}
            onClick={close}
          >
            <X size={18} />
          </button>
        )}
      </div>
      {phase === "review" && plan && (
        <>
          <h3>{tr("Связанные данные")}</h3>
          {plan.groups.length > 0 && (
            <div className="tabs traceTabs">
              {[tr("Все"), tr("Файлы"), tr("Реестр"), tr("Связи")].map(
                (label) => {
                  const count =
                    label === tr("Все")
                      ? plan.groups.length
                      : plan.groups.filter((g) => section(g) === label).length;
                  return (
                    count > 0 && (
                      <button
                        key={label}
                        className={view === label ? "on" : ""}
                        aria-pressed={view === label}
                        onClick={() => setView(label)}
                      >
                        {label} <span className="quantity">{count}</span>
                      </button>
                    )
                  );
                },
              )}
            </div>
          )}
          <p>
            {tr(
              "Для удаления только программы оставьте список пустым. Профиль, настройки и записи реестра можно отметить отдельно.",
            )}
          </p>
          {plan.groups.length > 0 ? (
            <>
              <label className="allTraces">
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = visible.some(some) && !all;
                  }}
                  onChange={() => setGroups(visible, !all)}
                />
                {tr("Все в разделе")}
                <b>
                  {tr("Выбрано ")}
                  {chosen.length}
                  {tr(" из ")}
                  {plan.groups.length}{" "}
                  <span className="readout">{size(sum(chosen))}</span>
                </b>
              </label>
              <ScrollBox label={tr("Связанные данные")} key={view}>
                {visible.map((g) => (
                  <div key={g.id} className="trace">
                    <div className="line">
                      <label>
                        <input
                          type="checkbox"
                          aria-label={tr(g.kind) + " " + g.path}
                          checked={full(g)}
                          ref={(el) => {
                            if (el) el.indeterminate = some(g) && !full(g);
                          }}
                          onChange={() => setGroups([g], !full(g))}
                        />
                        {section(g) === tr("Реестр") ? (
                          <Database size={20} />
                        ) : section(g) === tr("Связи") ? (
                          <Link2 size={20} />
                        ) : (
                          <FolderGlyph size={20} />
                        )}
                        <span className="text">
                          <b>{tr(g.kind)}</b>
                          <small title={g.path}>{g.path}</small>
                        </span>
                      </label>
                      <button
                        className="plain details"
                        aria-expanded={expanded === g.id}
                        onClick={() => {
                          expand(expanded === g.id ? undefined : g.id);
                          setLimit(60);
                        }}
                        title={tr("Состав группы")}
                        aria-label={
                          tr("Состав группы") +
                          " " +
                          tr(g.kind) +
                          " " +
                          (g.size ? size(g.size) : g.count + tr(" зап."))
                        }
                      >
                        <span className="traceAmount">
                          {g.size ? size(g.size) : g.count + tr(" зап.")}
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    </div>
                    {expanded === g.id && (
                      <div className="traceDetails">
                        {g.parts?.length ? (
                          <TraceChoices
                            group={g}
                            limit={limit}
                            has={(p) => has(g, p)}
                            change={(parts, value) =>
                              changeParts(g, parts, value)
                            }
                          />
                        ) : (
                          g.details
                            .slice(0, limit)
                            .map((text, index) => (
                              <small key={index}>{tr(text)}</small>
                            ))
                        )}
                        {g.details.length === 0 && (
                          <small>{tr("Пустая папка или раздел")}</small>
                        )}
                        {g.details.length > limit && (
                          <button
                            className="link"
                            onClick={() => setLimit(limit + 60)}
                          >
                            {tr("Показать ещё")}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </ScrollBox>
            </>
          ) : (
            <div className="empty smallEmpty">
              {tr("В проверенных местах связанных данных не найдено")}
            </div>
          )}
          {plan.skipped > 0 && (
            <button
              className="link heldReview"
              onClick={() => showCoverage(true)}
            >
              {tr("Почему пропущено")}{" "}
              <span className="quantity">{plan.skipped}</span>
              <ChevronRight size={16} />
            </button>
          )}
          {coverage && (
            <ProtectedLinks plan={plan} close={() => showCoverage(false)} />
          )}
        </>
      )}
      {phase === "confirm" && (
        <>
          <h3>
            {tr("Удалить программу")}
            {chosen.length ? tr(" и выбранные данные") : ""}?
          </h3>
          <p>
            {tr(
              "Запустится штатный деинсталлятор или откроются параметры Windows. Деинсталлятор может сам удалить часть данных. После проверки CleanMyWindows безвозвратно удалит выбранные остатки.",
            )}
          </p>
          {chosen.length > 0 && (
            <div className="review">
              {chosen.map((g) => (
                <div key={g.id} className="traceConfirm">
                  <small>
                    {tr(g.kind)} {g.path}
                  </small>
                  {g.parts?.length ? (
                    <details open={!selected.has(g.id)}>
                      <summary>
                        <ChevronRight className="disclosure" size={15} />
                        {tr("Файлы")}{" "}
                        <span className="quantity">{g.details.length}</span>{" "}
                        {size(g.size)}
                      </summary>
                      {g.details.slice(0, limit).map((v, i) => (
                        <small key={i}>{v}</small>
                      ))}
                      {g.details.length > limit && (
                        <button
                          className="link"
                          onClick={() => setLimit(limit + 60)}
                        >
                          {tr("Показать ещё")}
                        </button>
                      )}
                    </details>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {(working || phase === "loading") && (
        <div className="empty smallEmpty" role="status">
          <LoaderCircle className="spin" />
          {working
            ? tr("Завершите удаление в Windows. Идёт проверка…")
            : tr("Ищем файлы, записи реестра и системные связи…")}
        </div>
      )}
      {phase === "pending" && (
        <>
          <h3>{tr("Завершите удаление в Windows")}</h3>
          <p>
            {tr("Удалите «")}
            {app.name}
            {tr(
              "» в окне Windows и нажмите «Проверить удаление». До подтверждения от Windows файлы останутся на месте.",
            )}
          </p>
        </>
      )}
      {phase === "done" && result && (
        <>
          <h3>
            <CheckCircle2 size={22} />
            {tr(" Программа удалена")}
          </h3>
          <p>
            {tr("Дополнительно удалено объектов ")}
            {result.removed}.
          </p>
          {result.skipped > 0 && (
            <p className="warn">
              {tr("Пропущено объектов ")}
              {result.skipped}
            </p>
          )}
          {result.lines?.length ? (
            <TraceReport rows={result.lines} />
          ) : result.remaining.length > 0 ? (
            <>
              <b>{tr("Остались после удаления")}</b>
              <div className="review">
                {result.remaining.map((s) => (
                  <small key={s}>{s}</small>
                ))}
              </div>
            </>
          ) : (
            <small>{tr("В проверенных местах остатков не найдено.")}</small>
          )}
        </>
      )}
      {message && (
        <p className="warn" role="alert">
          {message}
        </p>
      )}
      {!working && (
        <div className="buttons">
          <button className="soft" onClick={dismiss}>
            {phase === "confirm"
              ? tr("Назад")
              : ["done", "error"].includes(phase)
                ? tr("Готово")
                : tr("Отмена")}
          </button>
          {phase === "review" && (
            <button className="soft accent" onClick={() => setPhase("confirm")}>
              {tr("Продолжить")}
              <ChevronRight size={16} />
            </button>
          )}
          {phase === "confirm" && (
            <button className="soft danger" onClick={remove}>
              <Trash2 size={16} />
              {tr("Удалить программу")}
            </button>
          )}
          {phase === "pending" && (
            <button className="soft accent" onClick={remove}>
              {tr("Проверить удаление")}
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}

function ProtectedLinks({
  plan,
  close,
}: {
  plan: AppReview;
  close: () => void;
}) {
  const reasons: Record<string, string> = {
    shared: tr("Папка используется несколькими приложениями"),
    ambiguous: tr("Владелец не установлен однозначно"),
    inaccessible: tr("Не удалось проверить все данные"),
    partial: tr("Достигнут лимит. "),
    registry: tr("Часть записей реестра недоступна"),
    sharedTask: tr("У задания несколько действий"),
    systemTask: tr("Системное задание или неизвестная учётная запись"),
    running: tr("Задание или служба работает"),
    dependency: tr("От службы зависят другие службы"),
    links: tr("Проверка ярлыков, служб и заданий не завершена"),
    provider: tr("Windows не передала список"),
  };
  const labels: Record<string, string> = {
    Shortcuts: tr("Ярлыки"),
    "Task Scheduler": tr("Планировщик заданий"),
    "Windows Services": tr("Службы Windows"),
  };
  return (
    <Sheet title={tr("Что останется защищённым")} close={close} wide>
      <p>
        {tr(
          "Эти объекты исключены из выбора. Штатный деинсталлятор может изменить свои данные самостоятельно.",
        )}
      </p>
      {plan.withheld?.map((row, i) => (
        <div key={i} className="line">
          <span className="text">
            <b>{reasons[row.reason] ?? reasons.inaccessible}</b>
            <small className="selectable">
              {row.reason === "provider"
                ? (labels[row.path] ?? row.path)
                : row.path}
            </small>
            {!!row.target && <small className="selectable">{row.target}</small>}
          </span>
        </div>
      ))}
      {!plan.withheld?.length && (
        <small>
          {tr("Не хватило прав или не удалось проверить владельца.")}
        </small>
      )}
      {plan.skipped > (plan.withheld?.length ?? 0) && (
        <p>
          {tr("Всего пропущено")} <b>{plan.skipped}</b>
        </p>
      )}
    </Sheet>
  );
}
function TraceChoices({
  group,
  limit,
  has,
  change,
}: {
  group: Trace;
  limit: number;
  has: (p: Part) => boolean;
  change: (parts: Part[], value: boolean) => void;
}) {
  const parts = group.parts!;
  const types: Record<string, string> = {
    cache: tr("Кэш"),
    logs: tr("Журналы"),
    profile: tr("Данные программы"),
    personal: tr("Личные данные"),
    install: tr("Установка"),
  };
  const byFolder = new Map<string, Part[]>();
  const prefix = (text: string) => text.split(/[\\/]/).slice(0, -1).join("\\");
  parts.forEach((p, i) => {
    const dir = prefix(group.details[i]);
    if (dir) {
      const list = byFolder.get(dir) ?? [];
      list.push(p);
      byFolder.set(dir, list);
    }
  });
  const shown = new Set<string>();
  return (
    <>
      {parts.slice(0, limit).map((p, i) => {
        const text = group.details[i];
        const parent = prefix(text);
        const folder = byFolder.get(parent);
        const include = !!folder && !shown.has(parent);
        shown.add(parent);
        return (
          <div key={p.id} className="traceItem">
            {include && (
              <label className="traceDirectory">
                <input
                  type="checkbox"
                  checked={folder.every(has)}
                  ref={(e) => {
                    if (e)
                      e.indeterminate = folder.some(has) && !folder.every(has);
                  }}
                  onChange={(e) => change(folder, e.target.checked)}
                />
                <FolderGlyph size={18} />
                <span className="text" title={parent}>
                  {parent}
                </span>
                <small>{size(sum(folder))}</small>
              </label>
            )}
            <label className={"traceChoice" + (folder ? " nested" : "")}>
              <input
                type="checkbox"
                aria-label={text}
                checked={has(p)}
                onChange={(e) => change([p], e.target.checked)}
              />
              <span className="text">
                <b title={text}>{text.split(/[\\/]/).pop()}</b>
                <small>{types[p.purpose]}</small>
              </span>
              <small>{size(p.size)}</small>
            </label>
          </div>
        );
      })}
    </>
  );
}
export function traceStatus(): Record<string, string> {
  return {
    native: tr("Удалено штатно"),
    cleaned: tr("Удалено CleanMyWindows"),
    changed: tr("Изменилось после проверки"),
    denied: tr("Нет доступа"),
    other: tr("Другой владелец"),
    kept: tr("Оставлено по выбору"),
    remaining: tr("Осталось"),
    unverified: tr("Не удалось проверить"),
    new: tr("Появилось после проверки"),
  };
}
function TraceReport({ rows }: { rows: RemovalLine[] }) {
  const [filter, show] = useState("all");
  const [max, more] = useState(60);
  const labels = traceStatus();
  const options = Object.fromEntries(
    ["all", ...new Set(rows.map((r) => r.status))].map((s) => [
      s,
      (s === "all" ? tr("Все") : labels[s]) +
        " " +
        (s === "all" ? rows.length : rows.filter((r) => r.status === s).length),
    ]),
  );
  const shown =
    filter === "all" ? rows : rows.filter((r) => r.status === filter);
  return (
    <>
      <div className="traceReportHead">
        <b>{tr("Результат по объектам")}</b>
        <Select
          label={tr("Исход удаления")}
          value={filter}
          options={options}
          change={(k) => {
            show(k);
            more(60);
          }}
        />
      </div>
      <ScrollBox label={tr("Результат по объектам")}>
        {shown.slice(0, max).map((e) => (
          <div key={e.id} className="line">
            <span className="text">
              <b>{labels[e.status]}</b>
              <small title={e.path}>{e.path}</small>
            </span>
            {e.size > 0 && <small>{size(e.size)}</small>}
          </div>
        ))}
        {max < shown.length && (
          <button className="link" onClick={() => more(max + 60)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
    </>
  );
}
