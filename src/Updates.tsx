import { useEffect, useRef, useState } from "react";
import { Download, RefreshCw, Radio, ArrowUpRight, Clock3 } from "./Glyphs";
import { call, date } from "./api";
import { Select } from "./Controls";
import { tr, locale } from "./i18n";

type Mode = "manual" | "notify" | "auto";
type Channel = "stable" | "preview";
type Result = {
  version: string | null;
  installed: boolean;
  notes?: string;
  published?: number;
};
function releaseText(body?: string) {
  const lines = (body || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const translated = lines.filter((s) => s.startsWith("[" + locale() + "]"));
  return (translated.length ? translated : lines)
    .map((s) =>
      s
        .replace(/^\[(ru|en)\]\s*/, "")
        .replace(/^[\s#*\-\d.]+\s+/, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/[\x60*_]/g, ""),
    )
    .filter(Boolean)
    .slice(0, 3)
    .join(" ")
    .slice(0, 480);
}
type Prompt = "enable" | "review" | "install" | "done" | "error";

function preference(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}
function failure(code: string) {
  switch (code) {
    case "update-invalid":
      return tr("Недопустимый пакет обновления.");
    case "update-changed":
      return tr("Версия изменилась. Проверьте обновления снова.");
    case "update-install":
      return tr("Не удалось запустить установщик.");
    case "update-portable":
      return tr("Автоустановка доступна для установленной копии.");
    case "update-download":
      return tr("Не удалось скачать обновление или проверить его подпись.");
    default:
      return tr(
        "Не удалось проверить обновления. Проверьте подключение к GitHub.",
      );
  }
}
export function useUpdates(notify: (message: string) => void) {
  const [mode, setMode] = useState<Mode>(() => {
    const value = preference("updates.mode");
    return value === "manual" || value === "auto" ? value : "notify";
  });
  const [channel, setChannel] = useState<Channel>(() =>
    preference("updates.channel") === "preview" ? "preview" : "stable",
  );
  const [frequency, interval] = useState(() =>
    ["start", "day", "week"].includes(preference("updates.interval") || "")
      ? preference("updates.interval")!
      : "day",
  );
  const [hidden, background] = useState(
    () => preference("updates.tray") === "true",
  );
  const [status, setStatus] = useState<Result>();
  const [checked, stamp] = useState(0);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [prompt, show] = useState<Prompt>();
  const dialog = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const freshLaunch = useRef(true);
  const installing = useRef(false);
  const checkingNow = useRef(false);

  async function install(version: string, automatic: boolean) {
    if (installing.current) return;
    installing.current = true;
    show("install");
    try {
      await call("install_update", { version, channel, automatic });
      // On Windows a successful handoff exits the application.
      show("done");
      setStatus(undefined);
    } catch (e) {
      setError(String(e));
      show("error");
    } finally {
      installing.current = false;
    }
  }
  async function check(background = false, initial = false) {
    if (installing.current || checkingNow.current) return;
    checkingNow.current = true;
    const id = ++sequence.current;
    setChecking(true);
    setError("");
    try {
      const info = await call<Result | null>("check_update", {
        channel,
        allowHidden: !background || hidden,
      });
      if (!info || id !== sequence.current) return;
      setStatus(info);
      stamp(Date.now());
      if (background && info.version) {
        if (
          initial &&
          mode === "auto" &&
          info.installed &&
          freshLaunch.current &&
          !document.hidden &&
          document.hasFocus()
        ) {
          void install(info.version, true);
        } else notify(tr("Доступно обновление в настройках ") + info.version);
      }
    } catch (e) {
      if (id === sequence.current) {
        setStatus(undefined);
        setError(String(e));
      }
    } finally {
      if (id === sequence.current) {
        setChecking(false);
        checkingNow.current = false;
      }
    }
  }
  useEffect(() => {
    // Never interrupt a session that the user has already started.
    const active = () => {
      freshLaunch.current = false;
    };
    window.addEventListener("pointerdown", active, true);
    window.addEventListener("keydown", active, true);
    window.addEventListener("blur", active);
    if (mode !== "manual" && (hidden || !document.hidden))
      void check(true, true);
    return () => {
      window.removeEventListener("pointerdown", active, true);
      window.removeEventListener("keydown", active, true);
      window.removeEventListener("blur", active);
    };
  }, []);
  useEffect(() => {
    if (mode === "manual" || frequency === "start") return;
    const id = setInterval(
      () => {
        if (hidden || !document.hidden) void check(true);
      },
      frequency === "week" ? 7 * 86400000 : 86400000,
    );
    return () => clearInterval(id);
  }, [mode, channel, frequency, hidden]);
  useEffect(() => {
    if (!prompt) return;
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, [!!prompt]);
  function change(key: "mode" | "channel", value: string) {
    sequence.current++;
    checkingNow.current = false;
    setChecking(false);
    setError("");
    setStatus(undefined);
    stamp(0);
    save("updates." + key, value);
    if (key === "mode") setMode(value as Mode);
    else setChannel(value as Channel);
  }
  const version = status?.version;
  const modeHelp =
    mode === "manual"
      ? tr("Только по кнопке «Проверить».")
      : mode === "notify"
        ? tr("Установка после подтверждения в приложении.")
        : tr("При запуске до начала работы. Portable — только уведомления.");
  const promptTitle =
    prompt === "enable"
      ? tr("Включить автоустановку?")
      : prompt === "review"
        ? tr("Установить обновление?")
        : prompt === "install"
          ? tr("Загружаем и проверяем подпись…")
          : prompt === "done"
            ? tr("Демонстрация завершена")
            : tr("Обновление не установлено");
  return {
    rows: (
      <div className="updateSettings">
        <div className="line">
          <RefreshCw size={22} />
          <div className="text">
            <b>{tr("Автообновления")}</b>
            <small>{modeHelp}</small>
          </div>
          <Select
            label={tr("Автообновления")}
            options={{
              manual: tr("Вручную"),
              notify: tr("Уведомлять"),
              auto: tr("Устанавливать"),
            }}
            value={mode}
            change={(value) =>
              value === "auto" && mode !== "auto"
                ? show("enable")
                : change("mode", value)
            }
          />
        </div>
        {mode !== "manual" && (
          <>
            <div className="line">
              <Clock3 size={22} />
              <div className="text">
                <b>{tr("Период проверки обновлений")}</b>
                <small>
                  {tr("Проверка при запуске и с выбранным интервалом.")}
                </small>
              </div>
              <Select
                label={tr("Период проверки обновлений")}
                value={frequency}
                change={(k) => {
                  interval(k);
                  save("updates.interval", k);
                }}
                options={{
                  start: tr("Только при запуске"),
                  day: tr("Раз в сутки"),
                  week: tr("Раз в неделю"),
                }}
              />
            </div>
            <div className="line">
              <RefreshCw size={22} />
              <span className="text">
                <b>{tr("Проверять в трее")}</b>
                <small>
                  {tr(
                    "Пока окно скрыто, можно получать уведомления о новых версиях. После выхода проверки прекращаются.",
                  )}
                </small>
              </span>
              <input
                role="switch"
                aria-label={tr("Проверять в трее")}
                type="checkbox"
                checked={hidden}
                onChange={() => {
                  save("updates.tray", String(!hidden));
                  background(!hidden);
                }}
              />
            </div>
          </>
        )}
        <div className="line">
          <Radio size={22} />
          <div className="text">
            <b>{tr("Канал обновлений")}</b>
            <small>
              {channel === "stable"
                ? tr("Только стабильные выпуски.")
                : tr("Включая предварительные версии.")}
            </small>
          </div>
          <Select
            label={tr("Канал обновлений")}
            options={{ stable: tr("Стабильный"), preview: "Preview" }}
            value={channel}
            change={(v) => change("channel", v)}
          />
        </div>
        <div className="line">
          <Download size={22} />
          <div className="text" role="status">
            <b>
              {checking
                ? tr("Проверяем обновления…")
                : version
                  ? tr("Доступна версия ") + version
                  : status
                    ? tr("Нет новых версий")
                    : tr("Обновления приложения")}
            </b>
            <small className={error ? "warn" : ""}>
              {error
                ? failure(error)
                : checked
                  ? tr("Проверено ") + date(checked)
                  : tr("Источник — GitHub Releases")}
            </small>
          </div>
          {version && !checking && (
            <button className="soft accent" onClick={() => show("review")}>
              {tr("Установить")}
            </button>
          )}
          <button className="soft" disabled={checking} onClick={() => check()}>
            {tr("Проверить")}
          </button>
        </div>
      </div>
    ),
    modal: prompt && (
      <dialog
        ref={dialog}
        aria-label={promptTitle}
        onCancel={(e) => {
          e.preventDefault();
          if (!installing.current) show(undefined);
        }}
      >
        <h2>{promptTitle}</h2>
        <p>
          {prompt === "enable" ? (
            tr(
              "При запуске установленная копия сможет загрузить подписанное обновление и перезапуститься без нового запроса. Если вы уже начали работу, появится уведомление. Для portable нужна ручная установка.",
            )
          ) : prompt === "review" ? (
            <>
              CleanMyWindows {version}{" "}
              {status?.installed
                ? tr("Приложение закроется и запустится снова.")
                : tr(
                    "Приложение установится в профиль Windows. Переносимый файл останется прежним.",
                  )}
            </>
          ) : prompt === "error" ? (
            failure(error)
          ) : prompt === "done" ? (
            tr("В деморежиме файлы не загружаются.")
          ) : (
            tr("Устанавливаем обновление. Приложение перезапустится.")
          )}
        </p>
        {prompt === "review" && version && (
          <>
            {!!status?.notes && (
              <p className="releaseChanges">{releaseText(status.notes)}</p>
            )}
            <button
              className="link"
              onClick={() =>
                call("support_link", { topic: "release", version }).catch(
                  notify,
                )
              }
            >
              {tr("Что нового")} {version}{" "}
              {status?.published ? date(status.published) : ""}
              <ArrowUpRight size={16} />
            </button>
          </>
        )}
        {prompt !== "install" && (
          <div className="buttons">
            <button autoFocus className="soft" onClick={() => show(undefined)}>
              {prompt === "review" || prompt === "enable"
                ? tr("Отмена")
                : tr("Закрыть")}
            </button>
            {prompt === "enable" && (
              <button
                className="soft accent"
                onClick={() => {
                  change("mode", "auto");
                  show(undefined);
                }}
              >
                {tr("Включить")}
              </button>
            )}
            {prompt === "review" && version && (
              <button
                className="soft accent"
                onClick={() => install(version, false)}
              >
                {tr("Установить")}
              </button>
            )}
          </div>
        )}
      </dialog>
    ),
  };
}
