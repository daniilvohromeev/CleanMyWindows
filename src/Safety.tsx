import { FolderGlyph } from "./StorageArt";
import {
  createContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ChevronRight,
  ShieldCheck,
  ShieldPlus,
  ShieldX,
  ClipboardList,
  X,
  RotateCcw,
} from "./Glyphs";
import { call, kinds, size, type Report, type Outcome, type Item } from "./api";
import { tr, locale } from "./i18n";
import { Select } from "./Controls";
import "./safety.css";

type Target = {
  path?: string;
  paths?: string[];
  packageId?: string;
  available?: string;
  product?: string;
  label?: string;
  module?: string;
};
export const scopeNames = (): Record<string, string> => ({
  all: tr("Все разделы"),
  files: tr("Мои файлы"),
  space: tr("Анализ диска"),
  lost: tr("Потеряшки"),
  clean: tr("Очистка"),
  privacy: tr("Приватность"),
  cloud: "OneDrive",
  apps: tr("Приложения"),
  updates: tr("Обновления WinGet"),
  resources: tr("Среды разработки и ИИ"),
});

export type Rule = {
  id: string;
  label: string;
  paths: string[];
  product: string | null;
  session: boolean;
  scope?: string;
  version?: string | null;
};
export const canonical = (s: string) =>
  s
    .replaceAll("/", "\\")
    .replace(/^\\\\\?\\/, "")
    .replace(/\\+$/, "")
    .toLowerCase();
export function covers(
  rules: Rule[],
  path: string,
  parents = false,
  module = "",
) {
  if (!rules.length) return false;
  const p = canonical(path) + "\\";
  return rules.some(
    (r) =>
      (!r.scope || r.scope === module) &&
      r.paths.some((v) => {
        const key = canonical(v) + "\\";
        return p.startsWith(key) || (parents && key.startsWith(p));
      }),
  );
}
export const Protections = createContext<{
  rules: Rule[];
  ask: (v: Target) => void;
}>({ rules: [], ask: () => {} });
export function Sheet({
  title,
  children,
  close,
  busy = false,
  wide = false,
  actions,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  wide?: boolean;
  actions?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-busy={busy}
      className={"sheet" + (wide ? " wideSheet" : "")}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="sheetHead">
        <h2>{title}</h2>
        <button
          className="plain"
          disabled={busy}
          onClick={close}
          aria-label={tr("Закрыть окно")}
        >
          <X size={19} />
        </button>
      </div>
      <div className="sheetContent">{children}</div>
      <div className="buttons">
        {actions ?? (
          <button className="soft" disabled={busy} onClick={close}>
            {tr("Готово")}
          </button>
        )}
      </div>
    </dialog>
  );
}

export function Protect(target: Target) {
  const { path, label } = target;
  const name = tr("Добавить в исключения");
  return (
    <Protections.Consumer>
      {({ ask }) => (
        <button
          type="button"
          className="plain guardButton"
          title={name}
          aria-label={name + " " + (label || path)}
          onClick={() => ask(target)}
        >
          <ShieldPlus size={17} />
        </button>
      )}
    </Protections.Consumer>
  );
}
export function useProtectionManager(notify: (s: unknown) => void) {
  const [rules, setRules] = useState<Rule[]>([]);
  const [target, ask] = useState<Target>();
  const [entry, type] = useState("");
  const [remove, setRemove] = useState<Rule>();
  const [batch, requestReset] = useState<Rule[]>([]);
  const [currentOnly, one] = useState(true);
  const [scope, setScope] = useState("all");
  const [view, changeView] = useState("every");
  const labels = scopeNames();
  const shown = rules.filter(
    (r) => view === "every" || (r.scope || "all") === view,
  );
  const clearing = batch.length > 0;
  const removing = !!remove || clearing;
  const [loading, setLoading] = useState(false);
  const [error, warn] = useState("");
  useEffect(() => {
    let mounted = true;
    call<Rule[]>("exclusion_list")
      .then((r) => {
        if (mounted) setRules(r);
      })
      .catch((e) => {
        if (mounted) {
          warn(String(e));
          notify(e);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);
  function close() {
    ask(undefined);
    setRemove(undefined);
    requestReset([]);
    setScope("all");
    one(true);
    type("");
    warn("");
  }
  async function change(session = false) {
    if (loading) return;
    setLoading(true);
    try {
      const list = clearing
        ? await call<Rule[]>("exclusion_reset", { ids: batch.map((r) => r.id) })
        : remove
          ? await call<Rule[]>("exclusion_remove", { id: remove.id })
          : await call<Rule[]>("exclusion_add", {
              path: target?.path || entry.trim() || null,
              product: target?.product ?? null,
              paths: target?.paths ?? null,
              package: target?.packageId
                ? {
                    id: target.packageId,
                    version: currentOnly ? target.available : null,
                  }
                : null,
              scope: target?.packageId
                ? "updates"
                : scope === "all"
                  ? ""
                  : scope,
              session,
            });
      setRules(list);
      notify(
        removing
          ? tr("Исключение снято. Повторите проверку.")
          : tr("Защита включена"),
      );
      close();
    } catch (e) {
      warn(String(e));
    } finally {
      setLoading(false);
    }
  }
  const settings = (
    <div className="guardSettings">
      <div className="line">
        <ShieldCheck size={22} />
        <div className="text">
          <b>
            {tr("Исключения")} <span className="quantity">{rules.length}</span>
          </b>
          <small>{tr("Файлы, папки и программы, защищённые от очистки")}</small>
        </div>
        <button className="soft" onClick={() => ask({})}>
          <ShieldPlus size={16} />
          {tr("Исключить путь")}
        </button>
      </div>
      {error && !target && !remove && <p className="warn">{error}</p>}
      {!!rules.length && (
        <div className="line">
          <Select
            label={tr("Показать исключения")}
            value={view}
            change={changeView}
            options={{
              every: tr("Все исключения"),
              ...Object.fromEntries(
                Object.entries(labels).filter(([id]) =>
                  rules.some((r) => (r.scope || "all") === id),
                ),
              ),
            }}
          />
          <button
            className="link"
            disabled={!shown.length}
            onClick={() => requestReset(shown)}
          >
            {tr("Сбросить список")}{" "}
            <span className="quantity">{shown.length}</span>
          </button>
        </div>
      )}
      {shown.map((r) => (
        <div key={r.id} className="line">
          <FolderGlyph size={18} />
          <div className="text">
            <b title={r.label}>{r.label}</b>
            <small>
              {r.session ? tr("До выхода из приложения") : tr("Постоянно")}
              {" " + labels[r.scope || "all"]}
              {r.scope === "updates" &&
                " " + r.product + " " + (r.version ?? tr("Все версии"))}
            </small>
          </div>
          <button
            className="plain"
            aria-label={tr("Снять защиту") + " " + r.label}
            title={tr("Снять защиту")}
            onClick={() => setRemove(r)}
          >
            <ShieldX size={18} />
          </button>
        </div>
      ))}
    </div>
  );
  const prompt = (target || removing) && (
    <Sheet
      title={removing ? tr("Снять защиту?") : tr("Добавить в исключения")}
      close={close}
      busy={loading}
      actions={
        <>
          <button className="soft" disabled={loading} onClick={close}>
            {tr("Отмена")}
          </button>
          {!removing && (
            <button
              className="soft"
              disabled={loading}
              onClick={() => change(true)}
            >
              {tr("До выхода")}
            </button>
          )}
          <button
            className={"soft " + (removing ? "danger" : "accent")}
            disabled={
              loading ||
              (!removing &&
                !target?.path &&
                !target?.product &&
                !target?.paths?.length &&
                !target?.packageId &&
                !entry.trim()) ||
              (target?.paths?.length ?? 0) > 2048
            }
            onClick={() => change(false)}
          >
            {removing ? tr("Снять защиту") : tr("Защитить")}
          </button>
        </>
      }
    >
      {clearing ? (
        <p>
          {tr("Будут сняты пользовательские правила")}{" "}
          <span className="quantity">{batch.length}</span>
        </p>
      ) : remove || target?.label || target?.path ? (
        <div className="pathText">
          {remove?.label || target?.label || target?.path}
        </div>
      ) : (
        <input
          className="pathInput"
          aria-label={tr("Полный путь")}
          placeholder="C:\Users\Alex\Documents"
          value={entry}
          onChange={(e) => type(e.target.value)}
        />
      )}
      {target?.paths && (
        <details>
          <summary>
            <ChevronRight className="disclosure" size={15} />
            {tr("Файлы")}{" "}
            <span className="quantity">{target.paths.length}</span>
          </summary>
          {target.paths.slice(0, 2048).map((p) => (
            <small className="pathLine" key={p}>
              {p}
            </small>
          ))}
        </details>
      )}
      {(target?.paths?.length ?? 0) > 2048 && (
        <p className="warn">
          {tr(
            "В одном списке может быть до 2048 исключений. Выберите папку или меньше файлов.",
          )}
        </p>
      )}
      {target?.packageId && (
        <div className="line">
          <span className="text">WinGet {target.packageId}</span>
          <Select
            label={tr("Какие версии скрывать")}
            value={currentOnly ? "one" : "all"}
            change={(key) => one(key === "one")}
            options={{
              one: tr("Только версия") + " " + target.available,
              all: tr("Все версии"),
            }}
          />
        </div>
      )}
      {target && !target.packageId && (
        <div className="line">
          <span className="text">{tr("Где действует защита")}</span>
          <Select
            label={tr("Область исключения")}
            value={scope}
            change={setScope}
            options={Object.fromEntries(
              Object.entries(labels).filter(
                ([k]) =>
                  k === "all" ||
                  (target.module
                    ? k === target.module
                    : target.product
                      ? k === "apps"
                      : k !== "updates"),
              ),
            )}
          />
        </div>
      )}
      <p>
        {target?.packageId
          ? tr(
              "Это обновление скроется для точного идентификатора WinGet. Программа останется в списке удаления.",
            )
          : removing
            ? tr(
                "Объект снова будет доступен для проверки. Системные ограничения сохранятся.",
              )
            : scope !== "all"
              ? tr(
                  "Исключение действует только в выбранном разделе. Общая защита всегда имеет приоритет.",
                )
              : tr(
                  "Отмеченные пути не будут предлагаться для очистки. Удаление их родительских папок с карты диска тоже будет заблокировано.",
                )}
      </p>
      {target?.product && (
        <p>
          {tr(
            "Защитим приложение и его известные папки. Штатный деинсталлятор Windows работает независимо.",
          )}
        </p>
      )}
      {error && <p className="warn">{error}</p>}
    </Sheet>
  );
  return { rules, ask, settings, prompt };
}
export function CoverageButton({ report }: { report: Report }) {
  const [open, show] = useState(false);
  const rows = report.coverage ?? [];
  const states: Record<string, string> = {
    complete: tr("Проверено"),
    disabled: tr("Отключено"),
    unavailable: tr("Источник недоступен"),
    unrecognized: tr("Структура не распознана"),
    deferred: tr("Не проверялось"),
    absent: tr("Папка отсутствует"),
    excluded: tr("Исключено"),
    partial: tr("Проверено частично"),
    denied: tr("Нет доступа"),
    limit: tr("Лимит"),
  };
  if (!rows.length) return null;
  return (
    <>
      <button
        className="soft coverageButton"
        title={tr("Область проверки")}
        aria-label={tr("Область проверки")}
        onClick={() => show(true)}
      >
        <ClipboardList size={17} />
      </button>
      {open && (
        <Sheet title={tr("Область проверки")} wide close={() => show(false)}>
          <p>
            {tr("Проверено файлов ")}
            {report.checked.toLocaleString(locale())}
            {" " +
              tr("В списке") +
              " " +
              report.files.length.toLocaleString(locale())}
            {tr(" Пропущено ")}
            {report.skipped.toLocaleString(locale())}
          </p>
          {rows.map((r, i) => (
            <div className="line scopeRow" key={i}>
              <div className="text">
                <b>
                  {kinds[r.kind] || r.kind}{" "}
                  {r.status === "complete" && !r.checked
                    ? tr("Папка пуста")
                    : states[r.status]}
                </b>
                <small>{r.path}</small>
                <small>
                  {tr("В списке")} {r.candidates ?? 0} {tr("Пропущено ")}
                  {r.skipped} {tr("Исключено")} {r.excluded}
                </small>
              </div>
              <b>{r.checked.toLocaleString(locale())}</b>
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}
export function outcomeReason(code: string | undefined) {
  return (
    (
      {
        unconfirmed: tr("Завершение не подтверждено"),
        unsynced: tr("Не удалось подтвердить синхронизацию OneDrive"),
        running: tr("Закройте программу и повторите проверку."),
        drive: tr("Диск или выбранная папка изменились. Повторите анализ."),
        changed: tr("Файл изменился или недоступен"),
        protected: tr("Защищено правилом исключения"),
        denied: tr("Нет доступа"),
        last_copy: tr("Нет подтверждённой независимой копии"),
        missing: tr("Файл не найден"),
        busy: tr("Файл занят или операция не выполнена"),
      } as Record<string, string>
    )[code || ""] || tr("Файл занят или операция не выполнена")
  );
}
export function OperationResult({
  outcome,
  entries,
  close,
  retry,
}: {
  outcome: Outcome;
  entries: Item[];
  close: () => void;
  retry: () => void;
}) {
  const done = new Set([...outcome.success, ...(outcome.pending ?? [])]);
  const failed = entries.filter((i) => !done.has(i.id));
  const [limit, more] = useState(60);
  return (
    <Sheet
      title={tr("Некоторые файлы пропущены")}
      wide
      close={close}
      actions={
        <>
          <button className="soft" onClick={close}>
            {tr("Готово")}
          </button>
          <button className="soft accent" onClick={retry}>
            <RotateCcw size={16} />
            {tr("Проверить пропущенные")}
          </button>
        </>
      }
    >
      <p>
        {tr("Обработано")} {done.size}{" "}
        {size(
          entries.filter((i) => done.has(i.id)).reduce((s, i) => s + i.size, 0),
        )}
        {tr(" Пропущено ")}
        {failed.length}
      </p>
      {failed.slice(0, limit).map((i) => (
        <div className="line" key={i.id}>
          <div className="text">
            <b>{outcomeReason(outcome.errors?.[i.id])}</b>
            <small>{i.path}</small>
          </div>
        </div>
      ))}
      {failed.length > limit && (
        <button className="link" onClick={() => more(limit + 60)}>
          {tr("Показать ещё")}
        </button>
      )}
    </Sheet>
  );
}
