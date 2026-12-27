import { useEffect, useState } from "react";
import { call, date, size, sum, type Info, type Report } from "./api";
import type { Assessment } from "./assessment";
import { cause, healthStatus } from "./signalText";
import { tr, locale } from "./i18n";
import { NoticeList } from "./Notices";
import type { MonitorController } from "./monitoring";
import type { Packages } from "./Packages";
import type { Operation } from "./activity";
import type { Code } from "./ledger";
import { candidates } from "./plan";
import { Sheet } from "./Safety";
import { Select, ScrollBox } from "./Controls";
import { Info as InfoIcon, ChevronRight, RefreshCw, History } from "./Glyphs";
import "./assistant.css";

export type AdviceTab = "tips" | "messages" | "later";
type Note = {
  key: string;
  title: string;
  why: string;
  reason: string;
  target: string;
  time: number;
  codes: Code[];
  topic: string;
};
type Muted = Record<string, { until: number; topic: string }>;
const mutedKey = "cmw.assistant.hidden";
function stored(): Muted {
  try {
    const data: Muted = JSON.parse(localStorage.getItem(mutedKey) || "{}");
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, v]) => v?.until > Date.now() && typeof v.topic === "string",
      ),
    );
  } catch {
    return {};
  }
}
export const aiKey = "cmw.local-advice";
export function AdvicePreference({
  enabled,
  change,
}: {
  enabled: boolean;
  change: (v: boolean) => void;
}) {
  const [confirm, ask] = useState(false);
  const title = tr("Локальные пояснения Ollama");
  return (
    <>
      <div className="line">
        <span className="text">
          <b>{title}</b>
          <small>
            {tr(
              "Только по запросу в «Помощнике». Требуется установленная модель.",
            )}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-label={title}
          checked={enabled}
          onChange={() => (enabled ? change(false) : ask(true))}
        />
      </div>
      {confirm && (
        <Sheet
          title={title}
          close={() => ask(false)}
          actions={
            <>
              <button className="soft" onClick={() => ask(false)}>
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                onClick={() => {
                  change(true);
                  ask(false);
                }}
              >
                {tr("Включить")}
              </button>
            </>
          }
        >
          <p>
            {tr(
              "После нажатия «Пояснить» будет доступен выбор установленной модели Ollama. Передаётся только общий вопрос на языке интерфейса. Названия файлов, показатели и имена устройств не передаются.",
            )}
          </p>
          <p>
            {tr(
              "Обращение идёт к локальному сервису 127.0.0.1. Приложение не загружает модели. Ответ может содержать ошибки и не запускает действия.",
            )}
          </p>
        </Sheet>
      )}
    </>
  );
}
function Explain({ topic }: { topic: string }) {
  const [models, set] = useState<{ name: string; digest: string }[]>(),
    [choice, pick] = useState(""),
    [text, show] = useState(""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  async function ask() {
    if (busy || localStorage.getItem(aiKey) !== "true") return;
    wait(true);
    warn("");
    try {
      if (!models?.length) {
        const data =
          await call<{ name: string; digest: string }[]>("advice_models");
        set(data);
        pick(data[0]?.digest || "");
        if (!data.length)
          warn(tr("Не найдены подтверждённые локальные модели."));
      } else
        show(
          await call("advice_explain", {
            key: topic,
            digest: choice,
            english: locale() === "en",
          }),
        );
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="tools adviceExplanation">
        {!!models?.length && (
          <Select
            label={tr("Локальная модель")}
            value={choice}
            options={Object.fromEntries(models.map((m) => [m.digest, m.name]))}
            change={(k) => {
              show("");
              pick(k);
            }}
          />
        )}
        <button className="soft" disabled={busy} onClick={ask}>
          {busy
            ? tr("Получаем сведения…")
            : models?.length
              ? tr("Получить пояснение")
              : tr("Пояснить с Ollama")}
        </button>
      </div>
      {text && <p className="modelAnswer">{text}</p>}
      {error && <small role="alert">{error}</small>}
    </>
  );
}
type Props = {
  health: Assessment;
  monitor: MonitorController;
  sys?: Info;
  sysTime: number;
  report?: Report;
  checked: number;
  packages: Packages;
  log: Operation[];
  ai: boolean;
  openEntry: (entry: Operation) => void;
  tab: AdviceTab;
  setTab: (t: AdviceTab) => void;
  open: (target: string) => void;
  reload: () => void;
};
export default function Assistant({
  health,
  monitor,
  sys,
  sysTime,
  report,
  checked,
  packages,
  log,
  ai,
  openEntry,
  open,
  tab,
  setTab,
  reload,
}: Props) {
  const [muted, update] = useState<Muted>(stored),
    [note, show] = useState<Note>();
  const now = Date.now();
  const advice: Note[] = health.signals.map((s) => {
    const [title, why, reason] = cause(s);
    return {
      key: s.key,
      title,
      why,
      reason,
      topic: s.kind,
      target: s.target,
      time: s.when,
      codes:
        s.kind === "space"
          ? ["map", "disk"]
          : s.kind === "recycle"
            ? ["recycle"]
            : ["smart"],
    };
  });
  if (sys?.broken?.length && sysTime > 0 && now - sysTime < 600000) {
    advice.push({
      key: "startup",
      topic: "startup",
      title: tr("Автозагрузка без программы"),
      why: tr("Записи без файла запуска") + "  " + sys.broken.length,
      reason: tr(
        "Запись ссылается на отсутствующий EXE. Проверьте владельца и путь. Для начала можно отключить запись до следующего входа.",
      ),
      target: "broken",
      time: sysTime,
      codes: ["startup"],
    });
  }
  if (report && checked && now - checked < 86400000) {
    const files = candidates(report.files, "clean");
    if (files.length)
      advice.push({
        key: "cleanup",
        topic: "cleanup",
        title: tr("Временные файлы"),
        why: size(sum(files)),
        reason: tr(
          "Это доступные временные файлы из последней проверки. Занятые файлы и исключения не входят в оценку.",
        ),
        target: "clean",
        time: checked,
        codes: ["cleanup", "plan"],
      });
    const groups = new Set(
      report.files.filter((f) => f.group).map((f) => f.group),
    );
    if (groups.size)
      advice.push({
        key: "duplicates",
        topic: "duplicates",
        title: tr("Повторяющиеся файлы"),
        why: tr("Групп дубликатов ") + groups.size,
        reason: tr(
          "Для удаления выберите лишние копии. В каждой группе останется как минимум один файл.",
        ),
        target: "duplicates",
        time: checked,
        codes: ["personal", "plan"],
      });
  }
  if (packages.checked && now - packages.checked < 86400000) {
    for (const entry of packages.list?.packages.slice(0, 5) ?? [])
      advice.push({
        key: "package/" + entry.id,
        topic: "update",
        title: entry.name,
        why: entry.installed + " → " + entry.available,
        reason: tr(
          "Обновление найдено в WinGet. Сверьте источник и версию перед установкой.",
        ),
        target: "package/" + entry.id,
        time: packages.checked,
        codes: ["update"],
      });
  }
  const visible = advice.filter((n) => !(muted[n.key]?.until > now));
  const hidden = Object.entries(muted).filter(([, v]) => v.until > now);
  const unresolved = monitor.notices.filter((n) => !n.read && !n.resolved);
  const related =
    note && log.find((e) => e.code && note.codes.includes(e.code));
  const topics: Record<string, string> = {
    disk: tr("Физический диск"),
    power: tr("Батарея"),
    capacity: tr("Ёмкость батареи"),
    temperature: tr("Температура"),
    recycle: tr("Корзина Windows"),
    memory: tr("Память"),
    cpu: tr("Процессор"),
    space: tr("Мало места на диске"),
    cleanup: tr("Временные файлы"),
    duplicates: tr("Дубликаты"),
    startup: tr("Автозагрузка"),
    update: tr("Обновления WinGet"),
  };
  const last = log.find((e) => e.code === "smart");
  function mute(n: Note, days: number) {
    update((prev) => ({
      ...prev,
      [n.key]: {
        until: days ? Date.now() + days * 86400000 : Number.MAX_SAFE_INTEGER,
        topic: n.topic,
      },
    }));
    show(undefined);
  }
  function restore(key: string) {
    update((prev) => {
      const out = { ...prev };
      delete out[key];
      return out;
    });
  }
  useEffect(() => {
    try {
      localStorage.setItem(mutedKey, JSON.stringify(muted));
    } catch {}
  }, [muted]);
  useEffect(() => {
    if (note && !advice.some((a) => a.key === note.key)) show(undefined);
  }, [health]);
  return (
    <>
      <header>
        <div className="headingText">
          <h2>{tr("Помощник")}</h2>
          <p>
            {health.state === "attention"
              ? tr("Есть показатели, которые стоит проверить")
              : healthStatus(health)}
          </p>
        </div>
        <button className="soft" onClick={() => open("history")}>
          <History size={16} />
          {tr("История")}
        </button>
        <button
          className="soft iconKey"
          aria-label={tr("Обновить список")}
          onClick={reload}
        >
          <RefreshCw size={17} />
        </button>
      </header>
      <div className="tabs assistantTabs">
        <button
          className={tab === "tips" ? "on" : ""}
          aria-pressed={tab === "tips"}
          onClick={() => setTab("tips")}
        >
          {tr("Рекомендации")}
        </button>
        <button
          className={tab === "messages" ? "on" : ""}
          aria-pressed={tab === "messages"}
          onClick={() => setTab("messages")}
        >
          {tr("Сообщения")}
          {!!unresolved.length && (
            <span className="quantity">{unresolved.length}</span>
          )}
        </button>
        {(hidden.length > 0 || tab === "later") && (
          <button
            className={tab === "later" ? "on" : ""}
            onClick={() => setTab("later")}
          >
            {tr("Скрытые советы")}
          </button>
        )}
      </div>
      <ScrollBox label={tr("Помощник")} key={tab}>
        {tab === "tips" && (
          <>
            {unresolved.length > 0 && (
              <NoticeList monitor={monitor} open={open} />
            )}
            {visible.map((n) => (
              <div className="line adviceRow" key={n.key}>
                <button
                  className="text launchDetail"
                  aria-label={tr("Подробнее") + " " + n.title}
                  onClick={() => show(n)}
                >
                  <b>{n.title}</b>
                  <small>{n.why}</small>
                </button>
                <button
                  className="plain"
                  aria-label={tr("Почему") + " " + n.title}
                  onClick={() => show(n)}
                >
                  <InfoIcon size={17} />
                </button>
                <button className="soft" onClick={() => open(n.target)}>
                  {tr("Проверить")}
                </button>
              </div>
            ))}
            {!visible.length && (
              <p>
                {health.incomplete
                  ? tr(
                      "Не хватает свежих сведений о памяти или системном диске.",
                    )
                  : hidden.length
                    ? tr("Показаны все доступные советы, кроме скрытых.")
                    : tr("По доступным показателям сейчас нет рекомендаций.")}
              </p>
            )}
            <h3>{tr("Источники")}</h3>
            <div className="line">
              <span className="text">
                <b>{tr("Состояние компьютера")}</b>
                <small>
                  {health.coreTime
                    ? date(health.coreTime)
                    : tr("Недостаточно данных")}
                </small>
              </span>
              <button className="link" onClick={() => open("health")}>
                {tr("Открыть")}
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="line">
              <span className="text">
                <b>{tr("Умная проверка")}</b>
                <small>
                  {last
                    ? tr("Последняя проверка ") + date(last.t)
                    : tr("Проверьте компьютер, чтобы увидеть рекомендации")}
                </small>
              </span>
              <button className="link" onClick={() => open("smart")}>
                {tr("Открыть")}
                <ChevronRight size={16} />
              </button>
            </div>
          </>
        )}
        {tab === "messages" && (
          <>
            <p>
              {tr(
                "До 50 последних уведомлений за 30 дней. Прочитанные можно удалить отдельно.",
              )}
            </p>
            {monitor.notices.length ? (
              <NoticeList monitor={monitor} open={open} all />
            ) : (
              <div className="empty">{tr("Новых сообщений нет")}</div>
            )}
          </>
        )}
        {tab === "later" &&
          (hidden.length ? (
            hidden.map(([key, v]) => (
              <div className="line" key={key}>
                <span className="text">
                  <b>
                    {advice.find((a) => a.key === key)?.title ||
                      topics[v.topic]}
                  </b>
                  <small>
                    {v.until === Number.MAX_SAFE_INTEGER
                      ? tr("До включения вручную")
                      : date(v.until)}
                  </small>
                </span>
                <button className="link" onClick={() => restore(key)}>
                  {tr("Вернуть")}
                </button>
              </div>
            ))
          ) : (
            <div className="empty">{tr("Нет скрытых советов")}</div>
          ))}
      </ScrollBox>
      {tab === "messages" && monitor.notices.length > 0 && (
        <footer>
          <button className="link" onClick={() => monitor.mark()}>
            {tr("Прочитать все")}
          </button>
          <button className="soft" onClick={() => open("settings")}>
            {tr("Виды уведомлений")}
          </button>
        </footer>
      )}
      {note && (
        <Sheet
          title={note.title}
          wide
          close={() => show(undefined)}
          actions={
            <>
              <button className="link" onClick={() => mute(note, 0)}>
                {tr("Не показывать")}
              </button>
              <button className="soft" onClick={() => mute(note, 7)}>
                {tr("На неделю")}
              </button>
              <button
                className="soft accent"
                onClick={() => {
                  show(undefined);
                  open(note.target);
                }}
              >
                {tr("Открыть")}
              </button>
            </>
          }
        >
          <div className="line dataPoint">
            <b>{note.why}</b>
            <small>{date(note.time)}</small>
          </div>
          <p>{note.reason}</p>
          {related && (
            <button
              className="link"
              onClick={() => {
                show(undefined);
                openEntry(related);
              }}
            >
              {tr("Последний отчёт")}
              <ChevronRight size={16} />
            </button>
          )}
          {ai && <Explain topic={note.topic} />}
        </Sheet>
      )}
    </>
  );
}
