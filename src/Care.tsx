import { CleanupGroups, cleanupFamily } from "./CleanupGroups";
import { Gem } from "./Scene";
import { useEffect, useState } from "react";
import {
  CheckCircle2,
  CircleHelp,
  ChevronRight,
  AlertTriangle,
  RefreshCw,
} from "./Glyphs";
import {
  call,
  kinds,
  size,
  sum,
  type Item,
  type Outcome,
  type Report,
} from "./api";
import { tr, locale } from "./i18n";
import type { Detail } from "./activity";
import { type Packages, VersionLine } from "./Packages";
import { outcomeReason, Sheet } from "./Safety";
import { candidates, type PlanDraft } from "./plan";
import { RuleInfo, ScanLimit } from "./ScanOptions";
import "./care.css";
import {
  dismissReceipt,
  runBatch,
  WorkStage,
  type BatchView,
} from "./WorkStage";
import { jobs as activityJobs } from "./jobs";

export const scopeLabel = (i: Item) =>
  [kinds[i.kind] || i.kind, i.profile].filter(Boolean).join(" ");
export function meaning(kind: string) {
  if (kind === "temp")
    return tr(
      "Временные данные установщиков и программ. Закройте их перед очисткой. Файлы в этой папке могут быть ещё нужны.",
    );
  if (kind === "logs" || kind === "reports" || kind.startsWith("rotation_"))
    return tr(
      "Диагностические отчёты и дампы. Сохраните их, если разбираете сбой вместе с поддержкой.",
    );
  if (kind === "graphics")
    return tr(
      "Кэш шейдеров. После удаления первая загрузка игры или графического приложения может занять больше времени.",
    );
  if (
    [
      "chrome",
      "edge",
      "brave",
      "firefox",
      "opera",
      "vivaldi",
      "chromeBeta",
      "edgeBeta",
    ].includes(kind)
  )
    return tr(
      "Кэш выбранного профиля браузера. Страницы могут загружаться дольше при первом посещении. Пароли, история и cookies исключены.",
    );
  if (kind === "cloud")
    return tr(
      "Синхронизированную копию можно перевести в онлайн-режим. Для повторного открытия нужен интернет.",
    );
  if (
    [
      "documents",
      "music",
      "desktop",
      "downloads",
      "videos",
      "location",
      "pictures",
    ].includes(kind)
  )
    return tr(
      "Личный файл. Проверьте содержимое и убедитесь, что у вас останется нужная копия.",
    );
  return tr(
    "Кэш конкретной программы. Обычно создаётся заново при следующем запуске. Для очистки закройте программу.",
  );
}
export function Explain({ item }: { item: Item }) {
  const [open, show] = useState(false);
  const title = tr("Что это за данные?");
  return (
    <>
      <button
        className="plain"
        aria-label={title + " " + item.path}
        title={title}
        onClick={() => show(true)}
      >
        <CircleHelp size={17} />
      </button>
      {open && (
        <Sheet title={title} close={() => show(false)}>
          <h3>{scopeLabel(item)}</h3>
          <div className="pathText">{item.path}</div>
          <p>{meaning(item.kind)}</p>
          <RuleInfo item={item} />
          <small>
            {size(item.size)} {tr("Изменено")}{" "}
            {new Date(item.modified / 1e6).toLocaleString(locale())}
          </small>
          {item.locked && (
            <p className="warn">
              {tr("Закройте программу и повторите проверку.")}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
type Props = {
  report: Report;
  chosen: Set<string>;
  extend: () => void;
  draft: PlanDraft;
  kept: Record<number, string>;
  packages: Packages;
  close: () => void;
  names: Record<string, string>;
  lock: (on: boolean) => void;
  done: (
    result: Outcome | undefined,
    items: Item[],
    detail: string,
    extra: Detail[],
    elapsed: number,
  ) => void;
};
type Failure = { label: string; message: string };
export function CarePlan({
  report,
  chosen,
  extend,
  draft,
  kept,
  packages,
  close,
  names,
  lock,
  done,
}: Props) {
  const { upgrades, update, disable, toggle, dns, flush } = draft;
  const eligible = ["clean", "privacy"]
    .filter((k) => chosen.has(k))
    .flatMap((k) => candidates(report.files, k));
  const picked = new Set(
    eligible.filter((f) => !draft.declined.has(f.id)).map((f) => f.id),
  );
  if (chosen.has("files"))
    for (const f of report.files)
      if (
        f.group &&
        !f.locked &&
        kept[f.group] !== f.id &&
        draft.selected.has(f.id)
      )
        picked.add(f.id);
  const [startup, loadStartup] = useState<
    {
      id: string;
      name: string;
      broken: boolean;
      editable: boolean;
      enabled: boolean | null;
    }[]
  >([]);
  const [phase, setPhase] = useState<"edit" | "review" | "run" | "result">(
    "edit",
  );
  const [progress, setProgress] = useState("");
  const [batch, track] = useState<BatchView>();
  const [failures, showFailures] = useState<Failure[]>([]);
  const [status, setStatus] = useState("");
  const [max, more] = useState(60);
  const [startupError, setError] = useState("");
  useEffect(() => {
    if (!chosen.has("speed")) return;
    let active = true;
    call<typeof startup>("startup_list")
      .then((items) => {
        if (active)
          loadStartup(items.filter((e) => e.broken && e.editable && e.enabled));
      })
      .catch((e) => {
        if (active) setError(String(e));
      });
    return () => {
      active = false;
    };
  }, []);
  const selected = report.files.filter((i) => picked.has(i.id) && !i.locked);
  const jobs =
    packages.list?.packages.filter(
      (p) => chosen.has("apps") && upgrades.has(p.id),
    ) || [];
  const toDisable = startup.filter((e) => disable.has(e.id));
  const count =
    selected.length +
    jobs.length +
    toDisable.length +
    Number(dns && chosen.has("speed"));
  const title =
    phase === "result"
      ? tr("Итоги плана")
      : phase === "review"
        ? tr("Подтвердите действия")
        : phase === "run"
          ? tr("Выполняем план")
          : tr("План действий");
  const toggleID = (from: Set<string>, id: string) => {
    const next = new Set(from);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };
  const duplicateGroups = new Map<number, Item[]>();
  if (chosen.has("files"))
    for (const item of report.files)
      if (item.group) {
        const files = duplicateGroups.get(item.group) ?? [];
        files.push(item);
        duplicateGroups.set(item.group, files);
      }
  async function run() {
    if (!count || phase !== "review") return;
    lock(true);
    setPhase("run");
    const task = activityJobs.begin(["smart"]);
    track({ items: selected });
    setProgress("");
    const started = performance.now();
    const errors: Failure[] = [];
    let files: Outcome | undefined;
    let tasks = 0;
    const steps: Detail[] = [];
    const completed = new Set<string>();
    const step = (kind: string, status: string) => {
      steps.push({ kind, status, bytes: 0 });
      task.progress(selected.length + steps.length, count);
    };
    try {
      if (selected.length) {
        try {
          files = await runBatch(selected, "delete", (sample) => {
            task.progress(sample[0], count);
            track({ items: selected, sample });
          });
          const success = new Set(files.success);
          for (const i of selected)
            if (!success.has(i.id))
              errors.push({
                label: i.path,
                message: outcomeReason(files.errors?.[i.id]),
              });
        } catch (e) {
          errors.push({ label: tr("Очистка"), message: String(e) });
        }
      }
      if (dns && chosen.has("speed")) {
        setProgress(tr("Кэш DNS"));
        try {
          await call("flush_dns");
          tasks++;
          step("dns", "ok");
          flush(false);
        } catch (e) {
          step("dns", "busy");
          errors.push({ label: tr("Кэш DNS"), message: String(e) });
        }
      }
      for (const entry of toDisable) {
        setProgress(entry.name);
        try {
          await call("startup_change", { id: entry.id, action: "disable" });
          tasks++;
          step("startup", "ok");
          completed.add(entry.id);
        } catch (e) {
          step("startup", "busy");
          errors.push({ label: entry.name, message: String(e) });
        }
      }
      for (const p of jobs) {
        setProgress(p.name);
        try {
          const result = await packages.install(p);
          const verified = result === tr("Версия подтверждена");
          step("updates", verified ? "ok" : "unverified");
          if (verified) tasks++;
          else errors.push({ label: p.name, message: result });
        } catch (e) {
          step("updates", "busy");
          errors.push({ label: p.name, message: String(e) });
        }
      }
      const success = new Set(files?.success);
      const bytes = sum(selected.filter((i) => success.has(i.id)));
      const detail =
        tr("Удалено файлов ") +
        success.size +
        " " +
        size(bytes) +
        " " +
        tr("Выполнено задач") +
        " " +
        tasks +
        tr(" Пропущено ") +
        errors.length;
      setStatus(detail);
      track({ items: selected, files: success.size, removed: bytes, tasks });
      task.finish(errors.length ? "ready" : "done");
      showFailures(errors);
      if (!errors.length) draft.reset();
      if (completed.size)
        toggle(new Set([...disable].filter((id) => !completed.has(id))));
      done(files, selected, detail, steps, performance.now() - started);
    } finally {
      task.finish("clear");
      lock(false);
      setPhase("result");
    }
  }
  function fileList(items: Item[], manual = false) {
    return items.slice(0, max).map((i) => {
      const checked = picked.has(i.id);
      const left = i.group
        ? duplicateGroups.get(i.group)?.filter((f) => !picked.has(f.id)).length
        : 0;
      const last =
        !!i.group && (left === 1 || kept[i.group] === i.id) && !checked;
      return (
        <label className="line planRow" key={i.id}>
          <input
            aria-label={i.path}
            type="checkbox"
            checked={checked}
            disabled={i.locked || (manual && last)}
            onChange={() => draft.decide([i.id], !checked)}
          />
          <span className="text">
            <b>
              {scopeLabel(i)}
              {last ? " " + tr("Эта копия останется") : ""}
            </b>
            <small>{i.path}</small>
            {!manual && (
              <small>
                {cleanupFamily(i)} {tr("старше порога проверки")}
              </small>
            )}
          </span>
          <b>{size(i.size)}</b>
        </label>
      );
    });
  }
  function next(n: number) {
    return n > max ? (
      <button className="link" onClick={() => more(max + 60)}>
        {tr("Показать ещё")}
      </button>
    ) : null;
  }
  const presentingWork =
    phase === "run" || (phase === "result" && !failures.length);
  return (
    <Sheet
      title={title}
      wide
      heading={!presentingWork}
      busy={phase === "run"}
      close={phase === "result" ? () => dismissReceipt(close) : close}
      actions={
        phase === "run" ? (
          <small>{tr("Дождитесь завершения")}</small>
        ) : phase === "result" ? undefined : (
          <>
            <button
              className="soft"
              onClick={phase === "review" ? () => setPhase("edit") : close}
            >
              {phase === "review" ? tr("Назад") : tr("Отмена")}
            </button>
            <button
              disabled={!count}
              className={
                "soft " +
                (phase === "review" && selected.length ? "danger" : "accent")
              }
              onClick={phase === "review" ? run : () => setPhase("review")}
            >
              {phase === "edit" ? tr("Проверить выбор") : tr("Выполнить план")}{" "}
              <ChevronRight size={16} />
            </button>
          </>
        )
      }
    >
      {presentingWork ? (
        <WorkStage
          items={batch?.items ?? []}
          sample={batch?.sample}
          removed={batch?.removed}
          files={batch?.files}
          finished={phase === "result"}
          tasks={batch?.tasks}
          title={title}
          task={progress}
        />
      ) : phase === "result" ? (
        <>
          <p className="planTotal">
            {failures.length ? (
              <AlertTriangle size={18} />
            ) : (
              <CheckCircle2 size={18} />
            )}
            {status}
          </p>
          {failures.slice(0, max).map((f, i) => (
            <div className="line" key={i}>
              <div className="text">
                <b>{f.message}</b>
                <small>{f.label}</small>
              </div>
            </div>
          ))}
          {next(failures.length)}
        </>
      ) : (
        <>
          <ScanLimit
            report={report}
            more={phase === "edit" ? extend : undefined}
          />
          <div className="planTotal">
            {tr("Выбрано ")}
            {selected.length}{" "}
            <span className="readout">{size(sum(selected))}</span>{" "}
            {count > selected.length && (
              <span className="otherTotal">
                {tr("Других действий")}{" "}
                <span className="quantity">{count - selected.length}</span>
              </span>
            )}
          </div>
          {phase === "edit" ? (
            <>
              <p>
                {tr(
                  "Составьте план. Вы можете раскрыть каждую категорию. Для личных файлов и обновлений нужны отдельные отметки.",
                )}
              </p>
              {["clean", "privacy"]
                .filter((k) => chosen.has(k))
                .map((k) => {
                  const files = candidates(report.files, k);
                  const included = files.filter((i) => picked.has(i.id));
                  const all =
                    files.length > 0 && files.length === included.length;
                  return (
                    <div key={k} className="planBlock">
                      <label className="line planRow">
                        <input
                          type="checkbox"
                          checked={all}
                          disabled={!files.length}
                          ref={(el) => {
                            if (el)
                              el.indeterminate = included.length > 0 && !all;
                          }}
                          onChange={() => {
                            draft.decide(
                              files.map((f) => f.id),
                              !all,
                            );
                          }}
                        />
                        <Gem name={k} />
                        <b>{names[k]}</b>
                        <span className="planAmounts">
                          <small>
                            {included.length}
                            {tr(" из ")}
                            {files.length}
                          </small>
                          <b>{size(sum(included))}</b>
                        </span>
                      </label>
                      {!!files.length && (
                        <details>
                          <summary>
                            <ChevronRight size={15} className="disclosure" />
                            {tr("Проверить файлы")}
                          </summary>
                          <CleanupGroups
                            plan
                            files={files}
                            selected={picked}
                            mark={(rows, on) =>
                              draft.decide(
                                rows.map((i) => i.id),
                                on,
                              )
                            }
                            render={(file) => fileList([file])[0]}
                          />
                        </details>
                      )}
                    </div>
                  );
                })}
              {chosen.has("files") && (
                <details className="planBlock">
                  <summary>
                    <ChevronRight size={15} className="disclosure" />
                    {tr("Дубликаты")}{" "}
                    <span className="quantity">{duplicateGroups.size}</span>
                  </summary>
                  <small>
                    {tr("В каждой группе останется хотя бы один файл.")}
                  </small>
                  {fileList([...duplicateGroups.values()].flat(), true)}
                  {next([...duplicateGroups.values()].flat().length)}
                </details>
              )}
              {chosen.has("speed") && (
                <div className="planBlock">
                  <h3>{tr("Быстродействие")}</h3>
                  {startupError && <p>{startupError}</p>}
                  {startup.map((s) => (
                    <label key={s.id} className="line">
                      <input
                        type="checkbox"
                        checked={disable.has(s.id)}
                        onChange={() => toggle(toggleID(disable, s.id))}
                      />
                      {tr("Отключить запуск отсутствующего приложения")}{" "}
                      {s.name}
                    </label>
                  ))}
                  <label className="line">
                    <input
                      type="checkbox"
                      checked={dns}
                      onChange={() => flush(!dns)}
                    />
                    {tr("Очистить кэш DNS?")}
                  </label>
                  <small>
                    {tr(
                      "Используйте только при проблемах с разрешением адресов.",
                    )}
                  </small>
                </div>
              )}
              {chosen.has("apps") && (
                <div className="planBlock">
                  <h3>{tr("Обновления WinGet")}</h3>
                  {packages.list?.packages.map((p) => (
                    <label className="line planRow" key={p.id}>
                      <input
                        type="checkbox"
                        checked={upgrades.has(p.id)}
                        onChange={() => update(toggleID(upgrades, p.id))}
                      />
                      <VersionLine upgrade={p} />
                    </label>
                  ))}
                  {!packages.list && (
                    <button
                      className="soft"
                      disabled={packages.checking}
                      onClick={() => packages.scan()}
                    >
                      <RefreshCw size={16} />
                      {tr("Проверить через WinGet")}
                    </button>
                  )}
                  {packages.error && <p>{packages.error}</p>}
                  {packages.list && !packages.list.packages.length && (
                    <p>{tr("Подходящих обновлений не найдено")}</p>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              {selected.length > 0 && (
                <>
                  <p className="warn">
                    {tr(
                      "Файлы будут удалены сразу, без корзины. Отменить удаление нельзя.",
                    )}
                  </p>
                  <div className="review">
                    {selected.slice(0, max).map((i) => (
                      <small key={i.id}>{i.path}</small>
                    ))}
                    {next(selected.length)}
                  </div>
                </>
              )}
              {dns && chosen.has("speed") && <p>{tr("Кэш DNS")}</p>}
              {toDisable.map((e) => (
                <p key={e.id}>
                  {tr("Отключить")} {e.name}
                </p>
              ))}
              {jobs.length > 0 && (
                <p>
                  {tr(
                    "Программы обновятся по очереди. Сохраните работу перед продолжением.",
                  )}
                </p>
              )}
              {jobs.map((p) => (
                <div className="line" key={p.id}>
                  <VersionLine upgrade={p} />
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Sheet>
  );
}
