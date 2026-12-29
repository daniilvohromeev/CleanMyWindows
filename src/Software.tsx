import { showLocation } from "./Locations";
import { UpdateSource, type UpdateProps } from "./SystemUpdates";
import {
  useContext,
  useEffect,
  useState,
  useLayoutEffect,
  useRef,
} from "react";
import {
  ShieldCheck,
  Search,
  X,
  Trash2,
  FolderOpen,
  Play,
  ChevronRight,
  Clock3,
  AudioLines,
  AlertCircle,
  History,
  CheckCircle2,
} from "./Glyphs";
import { call, date, size, type Product, type RemovalResult } from "./api";
import { tr, locale } from "./i18n";
import { ScrollBox, Select } from "./Controls";
import { Protections, Protect, Sheet } from "./Safety";
import { Uninstall } from "./Uninstall";
import {
  appSize,
  vendor,
  type Installed,
  type Observations,
  isUnused,
  useApplications,
} from "./appCenter";
import "./software.css";

function reasons(): Record<string, string> {
  return {
    dependency: tr("Общий компонент без отдельного запуска"),
    framework: tr("Общая библиотека"),
    system: tr("Системный компонент защищён"),
    external: tr("Управляется через библиотеку или магазин"),
    protected: tr("Защищено правилом исключения"),
  };
}
function AppMark({ app }: { app: Installed }) {
  const icon = app.footprint?.icon;
  if (icon)
    return (
      <img alt="" className="appImage" src={icon} width={30} height={30} />
    );
  const tone = [206, 232, 175, 273, 197, 218, 162][
    Array.from(app.name).reduce((s, c) => s + c.charCodeAt(0), 0) % 7
  ];
  return (
    <span
      aria-hidden
      className="appMonogram"
      style={{ "--hue": tone } as React.CSSProperties}
    >
      {Array.from(app.name)[0]?.toLocaleUpperCase()}
    </span>
  );
}
function volume(p: Installed) {
  const v = p.footprint;
  return appSize(p)
    ? (v?.inspected ? (v.skipped ? "≥ " : "") : "≈ ") + size(appSize(p))
    : "—";
}
export function UsageSettings({ usage }: { usage: Observations }) {
  const [confirm, ask] = useState(false);
  return (
    <>
      <div className="line">
        <Clock3 size={21} />
        <span className="text">
          <b>{tr("Учитывать использование программ")}</b>
          <small>
            {tr(
              "Раз в минуту при открытом приложении. Имена, издатели, версии и дни активности хранятся на этом ПК. Отключение стирает наблюдения.",
            )}
          </small>
          {usage.error && <small className="warn">{usage.error}</small>}
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={tr("Учитывать использование программ")}
          checked={usage.enabled}
          onChange={() => (usage.enabled ? ask(true) : usage.change(true))}
        />
      </div>
      {confirm && (
        <Sheet
          title={tr("Отключить и очистить наблюдения?")}
          close={() => ask(false)}
          actions={
            <>
              <button className="soft" onClick={() => ask(false)}>
                {tr("Отмена")}
              </button>
              <button
                className="soft danger"
                onClick={() => {
                  usage.change(false);
                  ask(false);
                }}
              >
                {tr("Очистить")}
              </button>
            </>
          }
        >
          <p>
            {tr(
              "Сведения о запусках и исчезнувших программах будут удалены с этого ПК.",
            )}
          </p>
        </Sheet>
      )}
    </>
  );
}
export type CatalogView = {
  source: string;
  subset: string;
  sort: string;
  query: string;
  limit: number;
  position: number;
  focus?: string;
  choices: Pick<Installed, "id" | "version" | "path">[];
};
type Props = {
  initial?: CatalogView;
  upgrades: import("./Packages").Upgrade[];
  update: (id: string, check?: boolean) => void;
  store: (name: string) => void;
  apps: Product[];
  usage: Observations;
  revision: number;
  showLost: (name: string, from: CatalogView) => void;
  complete: (p: Product, r: RemovalResult) => void;
  settings: () => void;
};
export function Applications({
  initial,
  upgrades,
  update,
  store,
  apps,
  usage,
  revision,
  showLost,
  complete,
  settings,
}: Props) {
  const { rules } = useContext(Protections);
  const roster = useApplications(apps, revision);
  const resume = useRef(initial);
  const position = useRef<HTMLDivElement>(null);
  const [source, filter] = useState(initial?.source ?? "all");
  const [subset, pick] = useState(initial?.subset ?? "all");
  const [sort, order] = useState(initial?.sort ?? "size");
  const [query, search] = useState(initial?.query ?? "");
  const [limit, more] = useState(initial?.limit ?? 70);
  const [selected, select] = useState(new Set<string>());
  const [chosen, inspect] = useState<Installed>();
  const [queue, schedule] = useState<Installed[]>([]);
  const [running, run] = useState<Installed>();
  const [results, add] = useState<Record<string, string>>({});
  const [batch, open] = useState(false);
  const [issues, showIssues] = useState(false);
  const [missing, previous] = useState(false);
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  const reasonsByKey = reasons();
  const blocked = (app: Installed) =>
    rules.some(
      (r) =>
        (!r.scope || r.scope === "apps") &&
        r.product &&
        (r.product === app.id ||
          r.label.toLowerCase() === app.name.toLowerCase()),
    )
      ? "protected"
      : app.block;
  const sources = [...new Set(roster.rows.map((r) => r.source))].sort();
  const q = query.toLowerCase().trim();
  const displayed = roster.rows
    .filter((a) => {
      if (source !== "all" && a.source !== source) return false;
      if (
        q &&
        ![a.name, a.path, a.publisher, a.version, a.native]
          .join(" ")
          .toLowerCase()
          .includes(q)
      )
        return false;
      const obs = usage.data[a.id];
      switch (subset) {
        case "unused":
          return !usage.error && !blocked(a) && isUnused(obs);
        case "frequent":
          return obs?.days >= 7;
        case "unknown":
          return !obs?.last;
        case "protected":
          return !!blocked(a);
        case "issues":
          return !!a.issue;
        case "open":
          return usage.active.has(a.id);
        default:
          return true;
      }
    })
    .sort((a, b) => {
      const alpha = a.name.localeCompare(b.name, locale());
      switch (sort) {
        case "publisher":
          return (
            vendor(a).localeCompare(vendor(b), locale(), {
              sensitivity: "base",
            }) || alpha
          );
        case "name":
          return alpha;
        case "last":
          return (
            (usage.data[b.id]?.last || 0) - (usage.data[a.id]?.last || 0) ||
            alpha
          );
        default:
          return appSize(b) - appSize(a) || alpha;
      }
    });
  const byVendor = new Map<string, { bytes: number; count: number }>();
  for (const a of displayed) {
    const key = vendor(a).toLowerCase();
    const group = byVendor.get(key) ?? { bytes: 0, count: 0 };
    group.bytes += appSize(a);
    group.count++;
    byVendor.set(key, group);
  }
  const checked = roster.rows.filter(
    (a) =>
      selected.has(a.id) &&
      !blocked(a) &&
      (a.registered || a.state === "package"),
  );
  const shown = new Set(displayed.map((a) => a.id));
  const hidden = checked.filter((a) => !shown.has(a.id)).length;
  const focused =
    chosen && (roster.rows.find((r) => r.id === chosen.id) ?? chosen);
  const packageUpdate =
    focused?.updateId &&
    upgrades.find(
      (u) =>
        u.id === focused.updateId &&
        u.source === "winget" &&
        u.installed === focused.version,
    );
  const canCheckUpdate =
    focused?.updateId &&
    !blocked(focused) &&
    !rules.some(
      (r) =>
        (!r.scope || r.scope === "updates") &&
        (r.product === focused.updateId ||
          (!r.scope && r.label.toLowerCase() === focused.name.toLowerCase())),
    );
  const choose = (a: Installed) => {
    const next = new Set(selected);
    if (next.has(a.id)) next.delete(a.id);
    else next.add(a.id);
    select(next);
  };
  const notify = (p: Installed) => {
    warn("");
    inspect(p);
  };
  useEffect(() => {
    if (!resume.current) more(70);
  }, [source, subset, query, sort]);
  function leftovers(name: string, focus?: string) {
    const scroller = position.current?.parentElement?.querySelector(".scroll");
    showLost(name, {
      source,
      subset,
      sort,
      query,
      limit,
      focus,
      position: scroller?.scrollTop ?? 0,
      choices: checked.map(({ id, version, path }) => ({ id, version, path })),
    });
  }
  useLayoutEffect(() => {
    const view = resume.current;
    if (!view || roster.loading) return;
    resume.current = undefined;
    const valid = new Map(roster.rows.map((r) => [r.id, r]));
    const retained = view.choices.filter((prev) => {
      const active = valid.get(prev.id);
      return (
        active?.registered &&
        active.version === prev.version &&
        active.path === prev.path &&
        !blocked(active)
      );
    });
    select(new Set(retained.map((r) => r.id)));
    const pane =
      position.current?.parentElement?.querySelector<HTMLElement>(".scroll");
    if (pane) pane.scrollTop = view.position;
    if (view.focus) {
      const target = Array.from(
        pane?.querySelectorAll<HTMLButtonElement>(".appInspect") ?? [],
      ).find((b) => b.dataset.product === view.focus);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    }
  }, [roster.loading]);
  function done(p: Installed, r: RemovalResult) {
    complete(p, r);
    add((prev) => ({
      ...prev,
      [p.id]: tr("Программа удалена") + " " + r.removed,
    }));
    select((prev) => {
      const next = new Set(prev);
      next.delete(p.id);
      return next;
    });
    roster.refresh();
  }
  function remove(p: Installed) {
    if (!blocked(p) && (p.registered || p.state === "package")) run(p);
  }
  async function access(p: Installed, launch: boolean) {
    if (busy) return;
    lock(true);
    try {
      if (launch) await call("app_launch", { id: p.id, version: p.version });
      else await showLocation({ kind: "app", id: p.id, version: p.version });
      warn("");
    } catch (e) {
      warn(String(e));
    } finally {
      lock(false);
    }
  }
  const pending = queue.find((a) => !results[a.id]);
  const measured = queue.filter((a) => a.footprint?.inspected);
  return (
    <>
      <div className="tools appFilters" ref={position}>
        <label className="search">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => search(e.target.value)}
            aria-label={tr("Поиск программ")}
            placeholder={tr("Поиск программ")}
          />
          {!!query && (
            <button
              aria-label={tr("Очистить поиск")}
              onClick={() => search("")}
            >
              <X size={15} />
            </button>
          )}
        </label>
        <Select
          label={tr("Источник")}
          value={source}
          change={filter}
          options={{
            all: tr("Все источники"),
            ...Object.fromEntries(sources.map((s) => [s, s])),
          }}
        />
        <Select
          label={tr("Состояние программы")}
          value={subset}
          change={pick}
          options={{
            all: tr("Все"),
            unused: tr("Не замечены 90 дней"),
            frequent: tr("Активны от 7 дней"),
            unknown: tr("Нет истории"),
            open: tr("Запущены"),
            issues: tr("Есть проблемы"),
            protected: tr("Защищённые"),
          }}
        />
        <Select
          label={tr("Сортировка")}
          value={sort}
          change={order}
          options={{
            size: tr("По размеру"),
            name: tr("По имени"),
            publisher: tr("По издателю"),
            last: tr("По активности"),
          }}
        />
      </div>
      <div className="appCaption">
        <b>
          {tr("Программы")}{" "}
          {(!roster.loading || displayed.length > 0) && (
            <span className="quantity">{displayed.length}</span>
          )}
        </b>
        <small>
          {roster.loading
            ? tr("Загружаем библиотеки…")
            : roster.measuring
              ? tr("Измеряем размер…")
              : tr("≈ оценка, ≥ неполный итог")}
        </small>
        {!!(roster.error || roster.issues.length) && (
          <button className="link" onClick={() => showIssues(true)}>
            <AlertCircle size={15} />
            {tr("Проверено частично")}
          </button>
        )}
        <button className="link" onClick={() => previous(true)}>
          <History size={15} />
          {tr("Изменения")}
          {usage.missing.length ? " " + usage.missing.length : ""}
        </button>
      </div>
      <ScrollBox label={tr("Приложения")} key={subset + source + sort}>
        {displayed.slice(0, limit).map((a, i) => {
          const state = blocked(a),
            obs = usage.data[a.id],
            group = byVendor.get(vendor(a).toLowerCase())!;
          return (
            <div key={a.id}>
              {sort === "publisher" &&
                (!i ||
                  vendor(displayed[i - 1]).toLowerCase() !==
                    vendor(a).toLowerCase()) && (
                  <div className="appPublisher">
                    <b>
                      {vendor(a)}{" "}
                      <span className="quantity">{group.count}</span>
                    </b>
                    <small>{size(group.bytes)}</small>
                  </div>
                )}
              <div className="line appRow">
                <input
                  type="checkbox"
                  aria-label={tr("В очередь") + " " + a.name}
                  disabled={!!state || (!a.registered && a.state !== "package")}
                  checked={selected.has(a.id) && !state}
                  onChange={() => choose(a)}
                />
                <button
                  className="appInspect"
                  data-product={a.id}
                  aria-label={tr("Свойства") + " " + a.name}
                  onClick={() => notify(a)}
                >
                  <AppMark app={a} />
                  <span className="text">
                    <b title={a.name}>{a.name}</b>
                    <small
                      className="appMeta"
                      title={[a.publisher, a.path, a.issue]
                        .filter(Boolean)
                        .join(", ")}
                    >
                      <span>{a.source}</span>
                      {a.version && <span>{a.version}</span>}
                      <span>
                        {sort === "last"
                          ? obs?.last
                            ? date(obs.last)
                            : tr("Нет истории")
                          : state
                            ? reasonsByKey[state]
                            : vendor(a)}
                      </span>
                    </small>
                  </span>
                </button>
                <b className="appBytes">{volume(a)}</b>
                {state ? (
                  <span className="appShield" title={reasonsByKey[state]}>
                    <ShieldCheck size={18} />
                  </span>
                ) : a.registered ? (
                  <Protect product={a.id} label={a.name} />
                ) : (
                  <span className="appShield" />
                )}
                <button
                  className="soft inspectApp"
                  disabled={!!state}
                  title={state ? reasonsByKey[state] : a.name}
                  aria-label={tr("Удалить ") + a.name}
                  onClick={() => remove(a)}
                >
                  <Trash2 size={16} />
                  {tr("Удалить")}
                </button>
              </div>
            </div>
          );
        })}
        {displayed.length > limit && (
          <button className="link" onClick={() => more(limit + 70)}>
            {tr("Показать ещё")}
          </button>
        )}
        {!displayed.length && (
          <div className="empty">
            {roster.loading ? (
              tr("Получаем сведения…")
            ) : !usage.enabled &&
              ["unused", "frequent", "open"].includes(subset) ? (
              <button className="link" onClick={settings}>
                {tr("Включите учёт использования в настройках")}
              </button>
            ) : subset === "unused" ? (
              tr(
                "Нужны 90 дней наблюдений без пропуска суток. Программы без истории и защищённые приложения исключены.",
              )
            ) : (
              tr("Программы не найдены")
            )}
          </div>
        )}
      </ScrollBox>
      <footer className="appFooter">
        <button className="link" onClick={() => leftovers("")}>
          {tr("Потеряшки")}
          <ChevronRight size={16} />
        </button>
        {hidden > 0 && (
          <small>
            {tr("Скрыто фильтром")} <span className="quantity">{hidden}</span>
          </small>
        )}
        {checked.length ? (
          <button
            className="soft accent"
            onClick={() => {
              schedule(checked);
              add({});
              open(true);
            }}
          >
            {tr("Проверить очередь")}{" "}
            <span className="quantity">{checked.length}</span>
          </button>
        ) : (
          <small>
            {tr("Выберите название, чтобы посмотреть источник и размер.")}
          </small>
        )}
      </footer>
      {issues && (
        <Sheet title={tr("Проверено частично")} close={() => showIssues(false)}>
          {roster.error && <p>{roster.error}</p>}
          {roster.issues.map((x) => (
            <p key={x}>{tr(x)}</p>
          ))}
        </Sheet>
      )}
      {missing && (
        <Sheet title={tr("Изменения")} close={() => previous(false)}>
          {!usage.enabled ? (
            <button
              className="link"
              onClick={() => {
                previous(false);
                settings();
              }}
            >
              {tr("Включите учёт использования в настройках")}
            </button>
          ) : !usage.missing.length ? (
            <p>{tr("Исчезнувших записей установки нет.")}</p>
          ) : (
            <>
              <p>
                {tr(
                  "Запись больше не видна в Windows. Это может быть смена версии, перенос или удаление. Откройте проверку остатков перед очисткой.",
                )}
              </p>
              {usage.missing.map((p, i) => (
                <div className="line" key={i}>
                  <span className="text">
                    <b>{p.name}</b>
                    <small>
                      {p.version} {date(p.absent!)}
                    </small>
                  </span>
                  <button className="link" onClick={() => leftovers(p.name)}>
                    {tr("Потеряшки")}
                    <ChevronRight size={15} />
                  </button>
                </div>
              ))}
            </>
          )}
        </Sheet>
      )}
      {focused && (
        <Sheet
          title={focused.name}
          close={() => {
            inspect(undefined);
          }}
          busy={busy}
          wide
          actions={
            <>
              <button
                className="soft"
                disabled={busy}
                onClick={() => {
                  inspect(undefined);
                }}
              >
                {tr("Закрыть")}
              </button>
              {focused.registered && !!focused.path && (
                <button
                  disabled={busy}
                  className="soft"
                  onClick={() => access(focused, false)}
                >
                  <FolderOpen size={16} />
                  {tr("Папка")}
                </button>
              )}
              {focused.launchable && !blocked(focused) && (
                <button
                  disabled={busy}
                  className="soft"
                  onClick={() => access(focused, true)}
                >
                  <Play size={16} />
                  {tr("Запустить")}
                </button>
              )}
              {!blocked(focused) && (
                <button
                  className="soft accent"
                  disabled={busy}
                  onClick={() => {
                    inspect(undefined);
                    remove(focused);
                  }}
                >
                  {tr("Связанные данные")}
                </button>
              )}
            </>
          }
        >
          <div className="line installIdentity">
            <AppMark app={focused} />
            <span className="text">
              <b>
                {focused.publisher && <>{tr("Издатель")} </>}
                {vendor(focused)}
              </b>
              <small>
                {[focused.source, focused.version, focused.native]
                  .filter(Boolean)
                  .join(" ")}
              </small>
            </span>
            <b>{volume(focused)}</b>
          </div>
          {focused.path && <div className="pathText">{focused.path}</div>}
          {blocked(focused) && (
            <p className="warn">{reasonsByKey[blocked(focused)]}</p>
          )}
          {focused.issue && (
            <p className="warn">
              {tr("Windows сообщает о проблеме пакета")} {focused.issue}
            </p>
          )}
          {focused.footprint?.inspected ? (
            <>
              <div className="summary installSize">
                {[
                  [tr("Установка"), focused.footprint.installed],
                  [tr("Данные программы"), focused.footprint.data],
                  [tr("Кэш"), focused.footprint.cache],
                ].map(([label, bytes]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <b>{size(Number(bytes))}</b>
                  </div>
                ))}
              </div>
              <small className="factLine">
                <span>
                  {tr("Файлы")}{" "}
                  {focused.footprint.files.toLocaleString(locale())}
                </span>
                {focused.footprint.shared > 0 && (
                  <span>
                    {tr("Общие")}{" "}
                    {focused.footprint.shared.toLocaleString(locale())}
                  </span>
                )}
                {focused.footprint.skipped > 0 && (
                  <span>
                    {tr("Пропущено ")}
                    {focused.footprint.skipped.toLocaleString(locale())}
                  </span>
                )}
              </small>
            </>
          ) : (
            <p>
              {focused.size
                ? tr(
                    "Размер указан установщиком. Замер недоступен или ещё идёт.",
                  )
                : tr("Размер неизвестен")}
            </p>
          )}
          <p className="factLine">
            <span>{tr("Последний замеченный запуск")}</span>
            {usage.data[focused.id]?.last ? (
              <>
                <span>{date(usage.data[focused.id].last)}</span>
                <span>
                  {tr("Дней активности")} {usage.data[focused.id].days}
                </span>
              </>
            ) : (
              <span>{tr("Нет истории")}</span>
            )}
          </p>
          {usage.data[focused.id]?.last > 0 && (
            <small>
              {tr(
                "Источник наблюдения — процессы Windows, опрошенные во время работы CleanMyWindows.",
              )}
            </small>
          )}
          {packageUpdate ? (
            <div className="line">
              <span className="text">
                <b>{tr("Обновления WinGet")}</b>
                <small>
                  {packageUpdate.installed} → {packageUpdate.available}
                </small>
              </span>
              <button
                className="soft"
                disabled={busy}
                onClick={() => update(packageUpdate.id)}
              >
                {tr("Открыть")}
                <ChevronRight size={16} />
              </button>
            </div>
          ) : canCheckUpdate && focused.updateId ? (
            <div className="line">
              <span className="text">
                <b>{tr("Обновления WinGet")}</b>
                <small>{focused.updateId}</small>
              </span>
              <button
                className="soft"
                disabled={busy}
                onClick={() => update(focused.updateId!, true)}
              >
                {tr("Проверить обновления")}
              </button>
            </div>
          ) : null}
          {focused.state === "package" && (
            <div className="line">
              <span className="text">
                <b>Microsoft Store</b>
              </span>
              <button
                className="soft"
                disabled={busy}
                onClick={() => store(focused.name)}
              >
                {tr("Проверить обновления")}
              </button>
            </div>
          )}
          <button
            className="link"
            disabled={busy}
            onClick={() => leftovers(focused.name, focused.id)}
          >
            {tr("Проверить остатки")}
            <ChevronRight size={16} />
          </button>
          {error && <p className="warn">{error}</p>}
        </Sheet>
      )}
      {batch && !running && (
        <Sheet
          title={tr("Очередь удаления")}
          close={() => open(false)}
          wide
          actions={
            <>
              <button className="soft" onClick={() => open(false)}>
                {pending ? tr("Остановить очередь") : tr("Готово")}
              </button>
              {pending && (
                <button
                  className="soft accent"
                  disabled={!!blocked(pending)}
                  onClick={() => run(pending)}
                >
                  {tr("Перейти к проверке")}
                  <ChevronRight size={16} />
                </button>
              )}
            </>
          }
        >
          <p>
            {tr("Перед удалением каждой программы можно проверить её данные.")}
          </p>
          <b>
            {tr("Измерено без повторов")} {measured.length}
            {tr(" из ")}
            {queue.length}
            {!!measured.length && (
              <span className="readout">
                {size(measured.reduce((s, p) => s + appSize(p), 0))}
              </span>
            )}
          </b>
          {queue.map((p) => (
            <div className="line" key={p.id}>
              {results[p.id] ? <CheckCircle2 size={18} /> : <AppMark app={p} />}
              <span className="text">
                <b>{p.name}</b>
                <small>
                  {results[p.id] || [p.source, p.version].join(" ")}
                </small>
              </span>
              <b>{volume(p)}</b>
              {!results[p.id] && (
                <button
                  className="plain"
                  aria-label={tr("Убрать из очереди") + " " + p.name}
                  onClick={() => {
                    schedule(queue.filter((i) => i.id !== p.id));
                    choose(p);
                  }}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
        </Sheet>
      )}
      {running && (
        <Uninstall
          key={running.id}
          app={running}
          family={
            !running.registered && running.state === "package"
              ? running.native
              : undefined
          }
          close={() => {
            if (!results[running.id]) open(false);
            run(undefined);
          }}
          complete={(r) => done(running, r)}
        />
      )}
    </>
  );
}

type Plugin = {
  name: string;
  path: string;
  owners: string[];
  vendor: string;
  version: string;
};
export function Components(props: UpdateProps) {
  const [plugins, fill] = useState<Plugin[]>();
  const [error, warn] = useState("");
  const [chosen, select] = useState<Plugin>();
  useEffect(() => {
    call<Plugin[]>("app_plugins").then(fill, (e) => warn(String(e)));
  }, []);
  const order =
    props.initial === "updates"
      ? (["updates", "windows"] as const)
      : (["windows", "updates"] as const);
  return (
    <ScrollBox label={tr("Компоненты")}>
      {order.map((kind) => (
        <UpdateSource key={kind} kind={kind} {...props} />
      ))}
      {error && <p className="warn">{error}</p>}
      <div className="line">
        <AudioLines size={22} />
        <div className="text">
          <b>
            {tr("Аудиоплагины VST3")}{" "}
            <span className="quantity">{plugins?.length ?? "…"}</span>
          </b>
          <small>{tr("Общие компоненты доступны только для просмотра.")}</small>
        </div>
      </div>
      {plugins?.map((p) => (
        <button
          key={p.path}
          className="line activityRow"
          onClick={() => select(p)}
        >
          <span className="text">
            <b>{p.name}</b>
            <small>{p.path}</small>
          </span>
          <ChevronRight size={17} />
        </button>
      ))}
      {chosen && (
        <Sheet title={chosen.name} close={() => select(undefined)}>
          <div className="pathText">{chosen.path}</div>
          <p>
            {[chosen.vendor, chosen.version].filter(Boolean).join(" ") ||
              tr("Издатель неизвестен")}
          </p>
          <p>
            {tr("Приложения-владельцы")}{" "}
            {chosen.owners.join(", ") || tr("Нет данных")}
          </p>
          <small>
            {tr(
              "Подходит для хостов VST3. Фактическое использование в проектах не проверялось.",
            )}
          </small>
        </Sheet>
      )}
    </ScrollBox>
  );
}
