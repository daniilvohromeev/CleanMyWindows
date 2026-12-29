import { pickReport } from "./Locations";
import { useEffect, useState } from "react";
import { ShieldCheck, Download, ChevronRight, Activity } from "./Glyphs";
import { duration, tr, historyTitle, historyDetail } from "./i18n";
import { Sheet, outcomeReason } from "./Safety";
import { traceStatus } from "./Uninstall";
import { kinds, call, preview, size, date } from "./api";
import {
  cloudDetail,
  cloudFigures,
  operationStats,
  exportRow,
  type Operation,
  type DiagnosticEvent,
} from "./activity";
import { Select } from "./Controls";
import catalog from "./rules.json";
import { version } from "../package.json";

function safeExport(e: Operation) {
  return {
    version,
    rules: catalog.version,
    t: Number(e.t),
    duration:
      e.elapsed ?? (e.finished ? Math.max(0, e.finished - e.t) : undefined),
    operation: e.code,
    bytes: Number(e.bytes) || 0,
    files: Number(e.files) || 0,
    requested: Number(e.requested) || 0,
    confirmed: Number(e.confirmed) || 0,
    rows: (e.rows ?? []).map(exportRow),
  };
}
function Export({ json, close }: { json: string; close: () => void }) {
  const [error, warn] = useState("");
  const [busy, working] = useState(false);
  const [saved, done] = useState(false);
  async function store() {
    working(true);
    try {
      const choice = await pickReport();
      if (!choice) return;
      if (preview) {
        const url = URL.createObjectURL(
          new Blob([json], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = "CleanMyWindows.json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      } else if (
        !(await call<boolean>("save_report", { json, token: choice.token }))
      )
        return;
      done(true);
    } catch (e) {
      warn(String(e));
    } finally {
      working(false);
    }
  }
  return (
    <Sheet
      title={tr("Проверить содержимое")}
      close={close}
      wide
      busy={busy}
      actions={
        saved ? undefined : (
          <>
            <button className="soft" onClick={close} disabled={busy}>
              {tr("Отмена")}
            </button>
            <button className="soft accent" onClick={store} disabled={busy}>
              <Download size={16} />
              {tr("Сохранить JSON")}
            </button>
          </>
        )
      }
    >
      <p>
        {tr(
          "В отчёте нет имён файлов, путей или содержимого документов. Копия сохранится там, где вы укажете. Отправки в сеть нет.",
        )}
      </p>
      {saved ? (
        <b>{tr("Отчёт сохранён")}</b>
      ) : (
        <pre className="auditJson">{json}</pre>
      )}
      {error && <p className="warn">{error}</p>}
    </Sheet>
  );
}
export function activityDetail(e: Operation) {
  return e.requested != null ? cloudDetail(e) : historyDetail(e.detail);
}
export function ActivityRow({
  entry: e,
  open,
}: {
  entry: Operation;
  open: () => void;
}) {
  return (
    <button
      className="line activityRow"
      onClick={open}
      aria-label={
        tr("Открыть отчёт") + " " + historyTitle(e.title) + " " + date(e.t)
      }
    >
      <span className="text">
        <b>{historyTitle(e.title)}</b>
        <small>{activityDetail(e)}</small>
      </span>
      <small>{date(e.t)}</small>
      <ChevronRight size={16} />
    </button>
  );
}
export function ActivityReport({
  entry: e,
  close,
}: {
  entry: Operation;
  close: () => void;
}) {
  const [json, send] = useState("");
  const [limit, more] = useState(60);
  const [filter, set] = useState("all");
  const type: Record<string, string> = {
    ...kinds,
    cloud: e.source?.provider || tr("Облако"),
    mail: tr("Почта"),
    dns: tr("Кэш DNS"),
    updates: tr("Обновления WinGet"),
    removal: tr("Удаление программы"),
    build: tr("Кэш проекта"),
    thumbnails: tr("Миниатюры Windows"),
    models: tr("Локальные модели"),
    startup: tr("Автозагрузка"),
    task: tr("Задачи"),
    summary: tr("Умная проверка"),
    disk: tr("Анализ диска"),
    bins: tr("Корзина Windows"),
    service: tr("Служба Windows"),
  };
  const labels: Record<string, string> = {
    ...traceStatus(),
    ok: tr("Выполнено"),
    pending: tr("Ожидает подтверждения"),
    unconfirmed: tr("Завершение не подтверждено"),
    complete: tr("Проверено"),
    absent: tr("Папка отсутствует"),
    deferred: tr("Не проверялось"),
    disabled: tr("Отключено"),
    excluded: tr("Исключено"),
    partial: tr("Проверено частично"),
    limit: tr("Лимит"),
    unavailable: tr("Источник недоступен"),
    unrecognized: tr("Структура не распознана"),
  };
  const status = (k: string) => labels[k] ?? outcomeReason(k);
  const rows = e.rows ?? [];
  const multiple = rows.length > 1 || (rows[0]?.count ?? 0) > 1;
  const shown =
    filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const options = Object.fromEntries(
    ["all", ...new Set(rows.map((r) => r.status))].map((k) => [
      k,
      k === "all" ? tr("Все") : status(k),
    ]),
  );
  return (
    <Sheet
      title={historyTitle(e.title)}
      wide
      close={close}
      actions={
        <>
          <button
            className="soft"
            onClick={() => send(JSON.stringify(safeExport(e), null, 2))}
          >
            <Download size={16} />
            {tr("Экспорт отчёта")}
          </button>
          <button className="soft accent" onClick={close}>
            {tr("Готово")}
          </button>
        </>
      }
    >
      <div className="reportTime">
        <time>{date(e.t)}</time>
        {e.elapsed != null || e.finished ? (
          <span>{duration(e.elapsed ?? Math.max(0, e.finished! - e.t))}</span>
        ) : null}
        {e.source && (
          <span>
            {e.source.action === "local"
              ? tr("Локальная копия")
              : e.source.action === "remote"
                ? tr("Облачный оригинал")
                : tr("Почта")}{" "}
            {e.source.provider}
          </span>
        )}
      </div>
      {e.requested != null ? (
        <div className="scanFigures reportProgress">
          {cloudFigures(e).map(([label, value]) => (
            <span key={label}>
              {label} <b>{value}</b>
            </span>
          ))}
        </div>
      ) : (
        <p>{activityDetail(e)}</p>
      )}
      {e.volumes?.map((v) => (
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
      {!!rows.length && (
        <>
          {multiple && (
            <div className="line auditHead">
              <span className="text">
                <small>
                  {tr(
                    "Номера соответствуют порядку при подтверждении. Имена не сохраняются.",
                  )}
                </small>
              </span>
              {Object.keys(options).length > 2 && (
                <Select
                  label={tr("Итог действия")}
                  value={filter}
                  options={options}
                  change={(k) => {
                    set(k);
                    more(60);
                  }}
                />
              )}
            </div>
          )}
          {shown.slice(0, limit).map((r, i) => (
            <div key={i} className="line">
              {multiple && (
                <small>
                  {r.ordinal}
                  {(r.count ?? 1) > 1 ? "–" + (r.ordinal! + r.count! - 1) : ""}
                </small>
              )}
              <span className="text">
                <b>{type[r.kind] ?? tr("Файлы")}</b>
                <small>{status(r.status)}</small>
              </span>
              {!!r.bytes &&
                (multiple ||
                  e.requested == null ||
                  r.bytes !== e.confirmed) && <b>{size(r.bytes)}</b>}
            </div>
          ))}
          {shown.length > limit && (
            <button className="link" onClick={() => more(limit + 60)}>
              {tr("Показать ещё")}
            </button>
          )}
        </>
      )}
      {json && <Export json={json} close={() => send("")} />}
    </Sheet>
  );
}
export function useMeasurements() {
  const [expires, until] = useState(0);
  const [events, set] = useState<DiagnosticEvent[]>([]);
  useEffect(() => {
    if (!expires) return;
    const sample = (e: Event) => {
      const data = (e as CustomEvent<DiagnosticEvent>).detail;
      if (Date.now() > expires || !/^[a-z_]{1,48}$/.test(data.action)) return;
      set((rows) =>
        [
          ...rows,
          { action: data.action, ok: !!data.ok, ms: Number(data.ms) },
        ].slice(-200),
      );
    };
    window.addEventListener("cmw-timing", sample);
    const end = setTimeout(() => until(0), Math.max(0, expires - Date.now()));
    return () => {
      clearTimeout(end);
      window.removeEventListener("cmw-timing", sample);
    };
  }, [expires]);
  return { expires, until, events, set };
}
export function Diagnostics({
  log,
  meter,
}: {
  log: Operation[];
  meter: ReturnType<typeof useMeasurements>;
}) {
  const { expires, until, events, set } = meter;
  const [json, send] = useState("");
  function inspect() {
    send(
      JSON.stringify(
        {
          version,
          ruleSet: catalog.version,
          mode: preview ? "demo" : "desktop",
          width: innerWidth,
          height: innerHeight,
          events,
          operations: log.slice(0, 20).map((e) => ({
            ...operationStats(e),
            t: Number(e.t),
            files: Number(e.files) || 0,
            bytes: Number(e.bytes) || 0,
          })),
        },
        null,
        2,
      ),
    );
  }
  return (
    <>
      <div className="line">
        <Activity size={21} />
        <span className="text">
          <b>{tr("Временная диагностика")}</b>
          <small>
            {expires
              ? tr("Сбор до") + " " + date(expires) + " " + events.length
              : tr(
                  "15 минут. Только названия системных команд, время и статус. Данные остаются в памяти.",
                )}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={tr("Временная диагностика")}
          checked={!!expires}
          onChange={() => until(expires ? 0 : Date.now() + 900000)}
        />
      </div>
      <div className="line">
        <ShieldCheck size={21} />
        <span className="text">
          <b>{tr("Отчёт для поддержки")}</b>
          <small>
            {tr(
              "Обезличенные итоги последних 20 операций и замеры текущего сеанса.",
            )}
          </small>
        </span>
        {!!events.length && (
          <button
            className="link"
            onClick={() => {
              until(0);
              set([]);
            }}
          >
            {tr("Очистить замеры")}
          </button>
        )}
        <button className="soft" onClick={inspect}>
          {tr("Посмотреть отчёт")}
        </button>
      </div>
      {json && <Export json={json} close={() => send("")} />}
    </>
  );
}
