import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { Select, ScrollBox } from "./Controls";
import { Sheet } from "./Safety";
import {
  Search,
  ChevronRight,
  RefreshCw,
  FolderOpen,
  ShieldCheck,
  Trash2,
  X,
} from "./Glyphs";
import { call, date, preview, size } from "./api";
import { locale, tr } from "./i18n";
import { clearSettings } from "./profile";
import type { Source } from "./Storage";
import "./preferences.css";

const groups = () => ({
  interface: tr("Интерфейс"),
  scan: tr("Проверка и очистка"),
  clients: tr("Подключения и Проводник"),
  monitor: tr("Монитор и уведомления"),
  rules: tr("Защита файлов"),
  updates: tr("Обновления"),
  privacy: tr("Данные приложения"),
  support: tr("Помощь"),
});
export type Section = keyof ReturnType<typeof groups>;
export type Destination = Section | "all" | "search";
export function Preferences({
  destination,
  sections,
}: {
  destination: Destination;
  sections: Record<Section, ReactNode>;
}) {
  const [query, filter] = useState(""),
    [section, choose] = useState<Section | "all">(
      destination === "search" ? "all" : destination,
    );
  const [none, empty] = useState(false);
  const host = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const catalog = groups();
  const keys = Object.keys(catalog) as Section[];
  const aliases: Record<Section, string> = {
    interface:
      "appearance language animations motion sound темы язык анимации звук интерфейс",
    scan: "scan cache temp files проверка очистка временные файлы загрузки",
    clients:
      "эксплорер проводник explorer папки подключения gmail почта почту browser аккаунты облако cloud",
    monitor:
      "трей в трее автозагрузка батарея датчики предупреждения tray startup login reminder alerts notifications",
    rules: "исключения исключить exclusions protected protected paths",
    updates: "автообновления версия preview stable update install обновления",
    privacy:
      "отчеты использование данных история сброс history data privacy usage reset",
    support: "справка помощь поддержка диагностика отчёт feedback report bug",
  };
  useEffect(() => {
    choose(destination === "search" ? "all" : destination);
    filter("");
    if (destination === "search") input.current?.focus();
    if (destination !== "search" && destination !== "all") {
      const selector = '[data-setting="' + destination + '"]';
      const t = requestAnimationFrame(() =>
        host.current
          ?.querySelector<HTMLElement>(selector + " :is(input,button):enabled")
          ?.focus({ preventScroll: true }),
      );
      return () => cancelAnimationFrame(t);
    }
  }, [destination]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    const q = query.trim().toLowerCase().replaceAll("ё", "е");
    let visible = 0;
    for (const id of keys) {
      const region = root.querySelector<HTMLElement>(
        '[data-setting="' + id + '"]',
      );
      if (!region) continue;
      const match =
        !q ||
        [catalog[id], aliases[id], region.textContent]
          .join(" ")
          .toLowerCase()
          .replaceAll("ё", "е")
          .includes(q);
      region.hidden = !match || (section !== "all" && section !== id);
      if (!region.hidden) visible++;
      const entries = Array.from(
        region.querySelectorAll<HTMLElement>(".line, .settingsAbout"),
      ).filter((node) => !node.closest("dialog"));
      const actual = entries.filter((node) => {
        const normalized = (node.textContent ?? "")
          .toLowerCase()
          .replaceAll("ё", "е");
        if (id === "monitor" && /^(трей|трее|tray)$/.test(q))
          return (
            node.querySelector("input")?.getAttribute("aria-label") ===
            tr("Монитор в трее")
          );
        return normalized.includes(q);
      });
      const narrow = !!q && actual.length > 0 && id !== "rules";
      for (const row of entries) row.hidden = narrow && !actual.includes(row);
    }
    empty(visible === 0);
  }, [query, section, sections]);
  useLayoutEffect(() => {
    host.current?.closest(".scroll")?.scrollTo(0, 0);
  }, [section, query]);
  const hint = tr("Поиск по настройкам");
  return (
    <>
      <header className="settingsHeader">
        <h2>{tr("Настройки")}</h2>
        <label className="search">
          <Search size={16} />
          <input
            ref={input}
            value={query}
            aria-label={hint}
            placeholder={hint}
            onChange={(e) => {
              choose("all");
              filter(e.target.value);
            }}
          />
          {query && (
            <button
              className="plain"
              aria-label={tr("Очистить поиск")}
              onClick={() => {
                filter("");
                input.current?.focus();
              }}
            >
              <X size={15} />
            </button>
          )}
        </label>
        <Select
          label={tr("Раздел настроек")}
          options={{ all: tr("Все разделы"), ...catalog }}
          value={section}
          change={(k) => {
            choose(k as Section | "all");
            filter("");
          }}
        />
      </header>
      <ScrollBox label={tr("Настройки")}>
        <div ref={host}>
          {keys.map((k) => (
            <div
              key={k}
              className="settingsGroup"
              data-setting={k}
              role="group"
              aria-labelledby={"group-" + k}
            >
              <h3 id={"group-" + k}>{catalog[k]}</h3>
              {sections[k]}
            </div>
          ))}
          {none && (
            <p className="settingsEmpty" role="status">
              {tr("Совпадений нет")}
            </p>
          )}
        </div>
      </ScrollBox>
    </>
  );
}
type Ready = {
  powershell: boolean;
  winget: boolean;
  cleanmgr: boolean;
  onedrive: boolean;
  notifications: boolean | null;
  personal: number;
};
type Review = {
  path: string;
  source?: Source;
  size?: number;
  modified?: number;
  product?: string;
  publisher?: string;
};
type Menu = { available: boolean; active: boolean; partial: boolean };
const readyKey = "cmw.ready";
export function useSystemUI(
  openFolder: (s: Source) => void,
  notify: (message: unknown) => void,
) {
  const [ready, set] = useState<Ready>(),
    [show, review] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  const [item, select] = useState<Review>();
  const [admin, ask] = useState(false);
  const take = async () => {
    try {
      const next = await call<Review | null>("shell_request");
      if (next) select(next);
    } catch (e) {
      notify(e);
    }
  };
  async function check(first = false) {
    wait(true);
    warn("");
    if (!first) review(true);
    try {
      const result = await call<Ready>("pc_ready");
      set(result);
      if (first) {
        localStorage.setItem(readyKey, "1");
        if (!result.powershell || result.personal < 3 || !result.winget)
          review(true);
      }
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    const skipped = Number(sessionStorage.getItem("cmw.reset.skipped"));
    sessionStorage.removeItem("cmw.reset.skipped");
    if (Number.isSafeInteger(skipped) && skipped > 0)
      notify(
        tr(
          "Сброс завершён. Неизвестные или недоступные файлы сохранены. Пропущено ",
        ) + skipped.toLocaleString(locale()),
      );
    if (!localStorage.getItem(readyKey)) void check(true);
    if (preview) {
      void take();
      return;
    }
    const attached = listen("shell-review", () => void take());
    void attached.then(() => take());
    return () => {
      void attached.then((off) => off());
    };
  }, []);
  function field(name: string, available: boolean | null, support: string) {
    return (
      <div key={name} className="line capability">
        <span className="text">
          <b>{name}</b>
          <small>{support}</small>
        </span>
        <b>
          {available == null
            ? tr("Нет данных")
            : available
              ? tr("Доступно")
              : tr("Недоступно")}
        </b>
      </div>
    );
  }
  async function cleanup() {
    wait(true);
    warn("");
    try {
      await call("system_cleanup");
      ask(false);
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  return {
    checks: () => void check(),
    elevate: () => {
      ask(true);
      warn("");
    },
    modal: item ? (
      <Sheet
        title={tr("Из Проводника")}
        close={() => select(undefined)}
        wide
        actions={
          <>
            <button className="soft" onClick={() => select(undefined)}>
              {tr("Закрыть")}
            </button>
            {item.source && (
              <button
                className="soft accent"
                onClick={() => {
                  const s = item.source!;
                  select(undefined);
                  openFolder(s);
                }}
              >
                {tr("Открыть обзор папки")}
              </button>
            )}
          </>
        }
      >
        <p className="selectable explorerTarget">{item.path}</p>
        {item.source ? (
          <p>{tr("Откроется карта этой папки. Ничего не будет удалено.")}</p>
        ) : (
          <>
            <p>{tr("Просмотр сведений без запуска программы.")}</p>
            <div className="line dataPoint">
              <small>{tr("Связанная программа")}</small>
              <b>{item.product || tr("Не удалось определить")}</b>
            </div>
            {item.publisher && (
              <div className="line dataPoint">
                <small>{tr("Издатель")}</small>
                <b>{item.publisher}</b>
              </div>
            )}
            <div className="line dataPoint">
              <small>{tr("Размер")}</small>
              <b>{item.size == null ? tr("Нет данных") : size(item.size)}</b>
            </div>
            {item.modified && (
              <div className="line dataPoint">
                <small>{tr("Изменено")}</small>
                <b>{date(item.modified)}</b>
              </div>
            )}
          </>
        )}
      </Sheet>
    ) : show ? (
      <Sheet
        title={tr("Доступность функций")}
        close={() => review(false)}
        wide
        busy={busy}
        actions={
          <>
            <button className="soft" disabled={busy} onClick={() => check()}>
              <RefreshCw size={17} className={busy ? "spin" : ""} />
              {tr("Обновить")}
            </button>
            <button
              className="soft accent"
              disabled={busy}
              onClick={() => review(false)}
            >
              {tr("Готово")}
            </button>
          </>
        }
      >
        <p>
          {tr(
            "Это проверка доступности без запроса дополнительных прав. Остальные функции продолжат работать независимо.",
          )}
        </p>
        {ready && (
          <>
            {field(
              "Windows PowerShell",
              ready.powershell,
              tr("Сведения об оборудовании и фоновых задачах"),
            )}
            {field("WinGet", ready.winget, tr("Обновления WinGet"))}
            {field(
              "OneDrive",
              ready.onedrive,
              tr("Локальная папка синхронизации"),
            )}
            {field(
              tr("Личные папки") + "  " + ready.personal + tr(" из ") + "6",
              ready.personal > 0,
              tr("Дубликаты, загрузки и большие файлы"),
            )}
            {field(
              tr("Уведомления Windows"),
              ready.notifications,
              tr("Помощник работает и без системных уведомлений"),
            )}
            {field(
              tr("Системная очистка"),
              ready.cleanmgr,
              tr("Открывается отдельно по запросу"),
            )}
          </>
        )}
        {error && (
          <p role="alert" className="warn">
            {error}
          </p>
        )}
      </Sheet>
    ) : admin ? (
      <Sheet
        title={tr("Открыть системную очистку?")}
        close={() => ask(false)}
        busy={busy}
        actions={
          <>
            <button className="soft" disabled={busy} onClick={() => ask(false)}>
              {tr("Отмена")}
            </button>
            <button className="soft accent" disabled={busy} onClick={cleanup}>
              {tr("Открыть в Windows")}
            </button>
          </>
        }
      >
        <p>
          {tr(
            "Windows запросит права только для cleanmgr.exe. Диск и файлы нужно будет выбрать в отдельном окне Windows. CleanMyWindows продолжит работу с обычными правами.",
          )}
        </p>
        {error && (
          <p className="warn" role="alert">
            {error}
          </p>
        )}
      </Sheet>
    ) : null,
  };
}
export function ExplorerSetting() {
  const [info, set] = useState<Menu>(),
    [pending, ask] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  async function configure(enabled: boolean | null) {
    wait(true);
    warn("");
    try {
      set(
        await call<Menu>("shell_menu", { enabled, english: locale() === "en" }),
      );
      ask(false);
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void configure(null);
  }, []);
  const title = tr("Команда в Проводнике");
  return (
    <>
      <div className="line">
        <FolderOpen size={21} />
        <span className="text">
          <b>{title}</b>
          <small>
            {info?.partial
              ? tr(
                  "Команда зарегистрирована частично. Выключите и включите её снова.",
                )
              : info?.available === false
                ? tr("Доступно в установленной версии Windows")
                : tr("Открывать обзор папки или EXE из контекстного меню")}
          </small>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={!!info && (info.active || info.partial)}
          disabled={busy || !info?.available}
          aria-label={title}
          onChange={(e) => (e.target.checked ? ask(true) : configure(false))}
        />
      </div>
      {pending && (
        <Sheet
          title={tr("Добавить команду в Проводник?")}
          close={() => ask(false)}
          busy={busy}
          actions={
            <>
              <button
                className="soft"
                disabled={busy}
                onClick={() => ask(false)}
              >
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                disabled={busy}
                onClick={() => configure(true)}
              >
                {tr("Включить")}
              </button>
            </>
          }
        >
          <p>
            {tr(
              "Команда «Проверить в CleanMyWindows» появится в меню папок и EXE текущего пользователя. В Windows 11 она может находиться в «Показать дополнительные параметры». Файлы не запускаются и не удаляются.",
            )}
          </p>
          {error && <p role="alert">{error}</p>}
        </Sheet>
      )}
      {error && !pending && <small role="alert">{error}</small>}
    </>
  );
}
export function ProfileReset({
  vault,
  blocked,
}: {
  vault: number;
  blocked: boolean;
}) {
  const [open, show] = useState(false),
    [all, choose] = useState(false),
    [confirmed, agree] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState("");
  async function reset() {
    if (!confirmed || busy || blocked) return;
    wait(true);
    warn("");
    try {
      const data = await call<{ skipped: number }>("clear_profile", { all });
      clearSettings(localStorage, all);
      if (data.skipped)
        sessionStorage.setItem("cmw.reset.skipped", String(data.skipped));
      location.reload();
    } catch (e) {
      warn(String(e));
      wait(false);
    }
  }
  return (
    <>
      <div className="line">
        <Trash2 size={21} />
        <span className="text">
          <b>{tr("Сброс данных CleanMyWindows")}</b>
          <small>{tr("Можно сохранить настройки и исключения")}</small>
        </span>
        <button
          className="soft"
          disabled={blocked}
          onClick={() => {
            choose(false);
            agree(false);
            show(true);
          }}
        >
          {tr("Проверить данные")}
        </button>
      </div>
      {open && (
        <Sheet
          title={tr("Сброс данных CleanMyWindows")}
          close={() => show(false)}
          busy={busy}
          wide
          actions={
            <>
              <button
                className="soft"
                onClick={() => show(false)}
                disabled={busy}
              >
                {tr("Отмена")}
              </button>
              <button
                className="soft danger"
                disabled={!confirmed || busy || blocked}
                onClick={reset}
              >
                {tr("Удалить и перезапустить")}
              </button>
            </>
          }
        >
          <div className="tabs">
            <button
              aria-pressed={!all}
              className={!all ? "on" : ""}
              disabled={busy}
              onClick={() => {
                choose(false);
                agree(false);
              }}
            >
              {tr("Оставить настройки")}
            </button>
            <button
              aria-pressed={all}
              className={all ? "on" : ""}
              disabled={busy}
              onClick={() => {
                choose(true);
                agree(false);
              }}
            >
              {tr("Полный сброс")}
            </button>
          </div>
          <p>
            {tr(
              "Удалятся история действий, сводки, уведомления, снимки датчиков и дисков, локальные наблюдения и отпечатки загрузок.",
            )}
          </p>
          {all && (
            <p>
              {tr(
                "Также удалятся настройки, исключения и список библиотек. Подключения приложения будут завершены. Команды Проводника и запуск монитора будут отключены. Расширение нужно удалить в браузере.",
              )}
            </p>
          )}
          <p>
            {tr(
              "Документы, файлы старого хранилища и данные у провайдеров сохранятся.",
            )}{" "}
            {vault > 0 && (
              <b>
                {tr("Файлы из прошлых версий")}{" "}
                <span className="quantity">{vault}</span>
              </b>
            )}
          </p>
          <label className="reviewConsent">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => agree(e.target.checked)}
            />
            {tr(
              "Удалить выбранные локальные данные приложения без возможности отмены",
            )}
          </label>
          {error && <small role="alert">{error}</small>}
        </Sheet>
      )}
    </>
  );
}
export function SystemTools({
  check,
  cleanup,
}: {
  check: () => void;
  cleanup: () => void;
}) {
  return (
    <>
      <button className="line systemLink" onClick={check}>
        <ShieldCheck size={21} />
        <span className="text">
          <b>{tr("Доступность функций")}</b>
          <small>{tr("Источники Windows и ограничения доступа")}</small>
        </span>
        <ChevronRight size={16} />
      </button>
      <button className="line systemLink" onClick={cleanup}>
        <Trash2 size={21} />
        <span className="text">
          <b>{tr("Системная очистка")}</b>
          <small>{tr("Отдельное окно Windows с запросом прав")}</small>
        </span>
        <ChevronRight size={16} />
      </button>
    </>
  );
}
