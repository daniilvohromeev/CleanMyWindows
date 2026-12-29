import { fileGlyph } from "./fileGlyph";
import { FolderGlyph } from "./StorageArt";
import { commandResult, jobs } from "./jobs";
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

type Phase = "loading" | "review" | "working" | "pending" | "done" | "error";

export function Uninstall({
  app,
  family,
  close,
  complete,
}: {
  app: Product;
  family?: string;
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
  const [checking, setChecking] = useState(false);
  const started = useRef(false);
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
  // Count each independently selectable file or registry/link entry.
  // A partial folder must never count as a fully selected group.
  const units = (plan?.groups ?? []).flatMap((g) =>
    (g.parts?.length
      ? g.parts
      : [{ id: g.id, purpose: "group", size: g.size }]
    ).map((part) => ({ g, part })),
  );
  const selectedUnits = units.filter(({ g, part }) => has(g, part));
  const optional = units.filter(({ part }) => part.purpose === "personal");
  const optionalCount = optional.filter(({ g, part }) => has(g, part)).length;
  const displayed = new Set(visible);
  const ordinary = units.filter(
    ({ g, part }) => displayed.has(g) && part.purpose !== "personal",
  );
  const marked = ordinary.filter(({ g, part }) => has(g, part)).length;
  const all = ordinary.length > 0 && marked === ordinary.length;
  function setUnits(list: typeof units, include: boolean) {
    const changed = new Set(list.map(({ part }) => part.id));
    const next = new Set<string>();
    for (const g of plan?.groups ?? []) {
      const parts = g.parts ?? [];
      if (!parts.length) {
        if (changed.has(g.id) ? include : selected.has(g.id)) next.add(g.id);
        continue;
      }
      const accepted = parts.filter((p) =>
        changed.has(p.id) ? include : has(g, p),
      );
      if (accepted.length === parts.length) next.add(g.id);
      else for (const p of accepted) next.add(p.id);
    }
    setSelected(next);
  }
  useEffect(() => {
    if (expanded === undefined) return;
    const region = ref.current?.querySelector<HTMLElement>(".scroll");
    const content = ref.current?.querySelector<HTMLElement>(".traceDetails");
    if (!content || !region) return;
    const item = content.closest(".trace")!.getBoundingClientRect();
    const area = region.getBoundingClientRect();
    if (item.bottom > area.bottom || item.top < area.top)
      region.scrollTop += item.top - area.top;
  }, [expanded, view]);
  const attention =
    result?.lines?.filter(
      (l) =>
        l.status === "new" ||
        (l.selected && !["native", "cleaned"].includes(l.status)),
    ).length ?? 0;
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    let disposed = false;
    call<AppReview>("app_review", {
      id: family ?? app.id,
      packageVersion: family ? app.version : null,
    })
      .then((p) => {
        if (disposed) return;
        setPlan(p);
        // Select the reviewed program data in every section, including registry
        // entries. Documents and saves need an explicit choice.
        const initial = new Set<string>();
        if (p.method)
          for (const group of p.groups) {
            const parts = group.parts ?? [];
            if (
              p.method !== "MSIX" &&
              parts.some((part) => part.purpose === "personal")
            ) {
              for (const part of parts)
                if (part.purpose !== "personal") initial.add(part.id);
            } else initial.add(group.id);
          }
        setSelected(initial);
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
  }, [app.id, family]);
  async function remove() {
    if (!plan?.method || working || started.current) return;
    started.current = true;
    const verify = phase === "pending";
    // A native uninstall can take several verification attempts. Keep a
    // single progress indicator until the final response or the timeout.
    const job = jobs.begin(["apps"]);
    setChecking(verify);
    setPhase("working");
    setMessage("");
    try {
      const submit = (check: boolean) =>
        call<RemovalResult>("uninstall", {
          token: plan.token,
          ids: check ? [] : [...selected],
          verify: check,
        });
      let response = await submit(verify);
      for (
        let attempt = 0;
        response.pending && !response.restart && attempt < (verify ? 1 : 6);
        attempt++
      ) {
        setChecking(true);
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        response = await submit(true);
      }
      job.finish(commandResult("uninstall", response));
      setResult(response);
      if (response.pending) {
        setPhase("pending");
        return;
      }
      setLimit(60);
      setPhase("done");
      complete(response);
    } catch (e) {
      setMessage(String(e));
      setPhase("error");
    } finally {
      job.finish("clear");
      started.current = false;
    }
  }
  function dismiss() {
    if (!working) close();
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
          {new Set(plan.groups.map(section)).size > 1 && (
            <div className="tabs traceTabs">
              {[tr("Все"), tr("Файлы"), tr("Реестр"), tr("Связи")].map(
                (label) => {
                  const count =
                    label === tr("Все")
                      ? units.length
                      : units.filter(({ g }) => section(g) === label).length;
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
          <p className={plan.method ? "" : "warn"} role="status">
            {!plan.method
              ? tr(
                  "Программа не поддерживает удаление без окон. Ничего не изменено.",
                )
              : plan.method === "MSIX"
                ? tr(
                    "Пакет и его локальные данные удалятся вместе. Другие учётные записи сохранятся.",
                  )
                : selectedUnits.length
                  ? tr(
                      "Удалим программу и отмеченные данные без корзины. Снимите отметки с того, что хотите оставить.",
                    )
                  : tr(
                      "Удалим только программу. Её собственные файлы могут быть удалены вместе с ней.",
                    )}
            {plan.machine &&
              " " + tr("Могут потребоваться права администратора.")}
          </p>
          {plan.groups.length > 0 ? (
            <>
              {optional.length > 0 &&
                (view === tr("Все") || view === tr("Файлы")) &&
                plan.method &&
                plan.method !== "MSIX" && (
                  <label className="allTraces personalTraces">
                    <input
                      type="checkbox"
                      checked={optionalCount === optional.length}
                      ref={(el) => {
                        if (el)
                          el.indeterminate =
                            optionalCount > 0 &&
                            optionalCount < optional.length;
                      }}
                      onChange={(e) => setUnits(optional, e.target.checked)}
                    />
                    {tr("Удалить также личные файлы и сохранения")}
                    <b className="readout">
                      {size(sum(optional.map((v) => v.part)))}
                    </b>
                  </label>
                )}
              {plan.method !== "MSIX" && (
                <label className="allTraces">
                  <input
                    type="checkbox"
                    disabled={!plan.method || !ordinary.length}
                    checked={all}
                    ref={(el) => {
                      if (el) el.indeterminate = marked > 0 && !all;
                    }}
                    onChange={() => setUnits(ordinary, !all)}
                  />
                  {optional.length &&
                  (view === tr("Все") || view === tr("Файлы"))
                    ? tr("Служебные данные")
                    : tr("Все в разделе")}
                  <b>
                    {tr("Выбрано ")}
                    {selectedUnits.length}
                    {tr(" из ")}
                    {units.length}{" "}
                    <span className="readout">
                      {size(sum(selectedUnits.map((u) => u.part)))}
                    </span>
                  </b>
                </label>
              )}
              <ScrollBox label={tr("Связанные данные")} key={view}>
                {visible.map((g) => (
                  <div key={g.id} className="trace">
                    <div className="line">
                      <label>
                        {plan.method !== "MSIX" && (
                          <input
                            type="checkbox"
                            aria-label={tr(g.kind) + " " + g.path}
                            disabled={!plan.method}
                            checked={full(g)}
                            ref={(el) => {
                              if (el) el.indeterminate = some(g) && !full(g);
                            }}
                            onChange={() =>
                              setUnits(
                                units.filter((u) => u.g === g),
                                !full(g),
                              )
                            }
                          />
                        )}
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
                        {g.parts?.length &&
                        plan.method &&
                        plan.method !== "MSIX" ? (
                          <TraceChoices
                            group={g}
                            limit={limit}
                            has={(p) => has(g, p)}
                            change={(parts, value) =>
                              setUnits(
                                parts.map((part) => ({ g, part })),
                                value,
                              )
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
      {(working || phase === "loading") && (
        <div className="empty smallEmpty" role="status">
          <LoaderCircle className="spin" />
          {working
            ? checking
              ? tr("Проверяем, завершилось ли удаление…")
              : tr("Удаляем программу и проверяем остатки…")
            : tr("Ищем файлы, записи реестра и системные связи…")}
        </div>
      )}
      {phase === "pending" && (
        <>
          <h3>{tr("Удаление ещё не подтверждено")}</h3>
          <p>
            {result?.restart
              ? tr(
                  "Для завершения нужен перезапуск компьютера. Связанные данные сохранены.",
                )
              : tr(
                  "Запись программы ещё есть. Повторная проверка не запускает удаление заново.",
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
            <b className="readout">{result.removed}</b>
          </p>
          {attention > 0 && (
            <p className="warn">
              {tr("Осталось проверить ")}
              <b className="readout">{attention}</b>
            </p>
          )}
          {result.restart && (
            <p>{tr("Чтобы завершить удаление, перезапустите компьютер.")}</p>
          )}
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
            {phase === "review" && plan?.method ? tr("Отмена") : tr("Готово")}
          </button>
          {phase === "review" && !!plan?.method && (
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
        const File = fileGlyph(text);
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
              <File size={18} />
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
