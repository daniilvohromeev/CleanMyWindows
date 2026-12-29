import { HelpLink } from "./Help";
import { useEffect, useRef, useState } from "react";
import { call, date } from "./api";
import { tr, locale } from "./i18n";
import { RefreshCw, Search } from "./Glyphs";
import { ScrollBox, Select } from "./Controls";
import { BrowserLink } from "./BrowserLink";
import { Sheet } from "./Safety";

export const privacyTabs = () => ({
  cache: tr("Кэш браузеров"),
  sites: tr("Данные браузера"),
  access: tr("Разрешения"),
  recent: tr("Недавние"),
  networks: "Wi-Fi",
});
export type PrivacyTab = keyof ReturnType<typeof privacyTabs>;
export function PrivacyTabs({
  value,
  go,
}: {
  value: PrivacyTab;
  go: (key: PrivacyTab) => void;
}) {
  return (
    <div className="tabs">
      {Object.entries(privacyTabs()).map(([k, label]) => (
        <button
          key={k}
          className={value === k ? "on" : ""}
          aria-pressed={value === k}
          onClick={() => go(k as PrivacyTab)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

type Entry = {
  id: string;
  name: string;
  target: string;
  modified?: number;
  locked: boolean;
  kind: string;
};
type Network = {
  id: string;
  removable: boolean;
  name: string;
  adapter: string;
  connected: boolean | null;
  managed: boolean;
};
type Permission = {
  id: string;
  action?: "revoke" | "restore" | null;
  app: string;
  group: string;
  status: string;
  desktop: boolean;
};
type Access = { rows: Permission[]; missing: string[] };
type WiFi = { profiles: Network[]; denied: boolean; unavailable: boolean };
const permissions = (): Record<string, string> => ({
  camera: tr("Камера"),
  microphone: tr("Микрофон"),
  location: tr("Геолокация"),
  contacts: tr("Контакты"),
  calendar: tr("Календарь"),
  documents: tr("Документы"),
  pictures: tr("Изображения"),
  videos: tr("Видео"),
  music: tr("Музыка"),
  filesystem: tr("Файловая система"),
  notifications: tr("Уведомления"),
  account: tr("Данные учётной записи"),
});
const labels = (): Record<string, string> => ({
  allowed: tr("Разрешено"),
  denied: tr("Запрещено"),
  prompt: tr("Запрашивать"),
  unknown: tr("Нет данных"),
});
const historyKey = "cmw.access.v1";
async function key(row: Permission) {
  const data = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(row.group + "/" + row.app),
  );
  return Array.from(new Uint8Array(data), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
async function differences(rows: Permission[], reset = false) {
  const prev: Record<string, string> = reset
    ? {}
    : JSON.parse(localStorage.getItem(historyKey) ?? "{}");
  const next: Record<string, string> = {};
  const changed: string[] = [];
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    const ids = await Promise.all(part.map(key));
    part.forEach((r, j) => {
      const k = ids[j];
      if (r.status === "allowed" && ["denied", "prompt"].includes(prev[k]))
        changed.push(r.group + "/" + r.app);
      next[k] = r.status;
    });
  }
  return { changed, next };
}
export function PrivacyPanel({
  tab,
  initial,
  record,
  notify,
}: {
  tab: PrivacyTab;
  initial: string;
  record: (title: string, detail: string) => void;
  notify: (msg: unknown) => void;
}) {
  const [wifi, networks] = useState<WiFi>(),
    [list, show] = useState<Entry[]>([]),
    [permissionsData, load] = useState<Access>();
  const [filter, pick] = useState(tab === "access" ? initial : "all");
  const [query, search] = useState("");
  const [pending, ask] = useState<Entry>();
  const [choice, review] = useState<Network | Permission>();
  const [failure, fail] = useState("");
  const [working, lock] = useState(true),
    [error, warn] = useState("");
  const [watch, toggle] = useState(
    () => localStorage.getItem(historyKey) !== null,
  );
  const [changes, flag] = useState<string[]>([]),
    [seen, time] = useState<number>();
  const [limit, more] = useState(80);
  const seq = useRef(0);
  async function read(observe = watch, reset = false, fresh?: Access) {
    const ticket = ++seq.current;
    lock(true);
    warn("");
    try {
      if (tab === "recent") show(await call<Entry[]>("recent_list"));
      if (tab === "networks") networks(await call<WiFi>("wifi_profiles"));
      if (tab === "access") {
        const data = fresh ?? (await call<Access>("permissions_list"));
        if (ticket !== seq.current) return;
        load(data);
        time(Date.now());
        if (observe) {
          const values = await differences(data.rows, reset);
          if (ticket !== seq.current) return;
          localStorage.setItem(historyKey, JSON.stringify(values.next));
          flag(values.changed);
          toggle(true);
        }
      }
    } catch (e) {
      if (ticket === seq.current) warn(String(e));
    } finally {
      if (ticket === seq.current) lock(false);
    }
  }
  useEffect(() => {
    void read();
    return () => {
      ++seq.current;
    };
  }, [tab, watch]);
  function confirm(row: Network | Permission) {
    fail("");
    review(row);
  }
  const actionName = (item: Network | Permission) =>
    "adapter" in item
      ? tr("Забыть сеть")
      : item.action === "restore"
        ? tr("Вернуть доступ")
        : tr("Отозвать доступ");
  async function apply() {
    if (!choice || working) return;
    lock(true);
    fail("");
    try {
      if ("adapter" in choice) {
        const data = await call<WiFi>("wifi_forget", { id: choice.id });
        networks(data);
        const detail = tr("Профиль Wi-Fi удалён");
        record("Wi-Fi", detail);
        notify(detail);
      } else {
        const next = await call<Access>("permission_change", {
          id: choice.id,
          action: choice.action,
        });
        await read(watch, false, next);
        const detail =
          choice.action === "revoke"
            ? tr("Доступ отозван")
            : tr("Доступ восстановлен");
        record(permissions()[choice.group], detail);
        notify(detail);
      }
      review(undefined);
    } catch (e) {
      fail(String(e));
    } finally {
      lock(false);
    }
  }
  if (tab === "sites") return <BrowserLink />;
  const contains = (s: string) =>
    s.toLowerCase().includes(query.trim().toLowerCase());
  const menu = permissions();
  const states = labels();
  const recent = list.filter(
    (e) =>
      (filter === "all" || filter === e.kind) &&
      contains(e.target + " " + e.name),
  );
  const profiles =
    wifi?.profiles.filter((n) => contains(n.name + " " + n.adapter)) ?? [];
  const rows = (permissionsData?.rows ?? [])
    .filter((r) => r.group === filter && contains(r.app))
    .sort((a, b) => a.app.localeCompare(b.app, locale()));
  async function remove() {
    if (!pending || working || pending.locked) return;
    lock(true);
    try {
      await call("remove_recent", { id: pending.id });
      show((prev) => prev.filter((e) => e.id !== pending.id));
      record(tr("Недавние"), tr("Убран один ярлык"));
      notify(tr("Ярлык убран. Исходный объект сохранён."));
    } catch (e) {
      warn(String(e));
    } finally {
      ask(undefined);
      lock(false);
    }
  }
  return (
    <>
      <div className="tools">
        {tab === "access" && (
          <Select
            label={tr("Категория доступа")}
            options={menu}
            value={filter}
            change={(k) => {
              pick(k);
              more(80);
            }}
          />
        )}
        {tab === "recent" && (
          <Select
            label={tr("Тип файла")}
            options={{
              all: tr("Все"),
              document: tr("Документы"),
              app: tr("Программы"),
              network: tr("Сетевые пути"),
            }}
            value={filter}
            change={pick}
          />
        )}
        <label className="search">
          <Search size={16} />
          <input
            aria-label={tr("Поиск")}
            placeholder={tr("Поиск")}
            value={query}
            onChange={(e) => {
              search(e.target.value);
              more(80);
            }}
          />
        </label>
        <button
          className="soft iconKey"
          aria-label={tr("Обновить")}
          disabled={working}
          onClick={() => read()}
        >
          <RefreshCw size={17} className={working ? "spin" : ""} />
        </button>
      </div>
      {tab === "recent" && (
        <small className="assetHint">
          {tr(
            "Удаляется только ярлык из списка недавних. Быстрый доступ, файлы и сетевые подключения останутся. Если закрепление проверить не удалось, действие недоступно.",
          )}
        </small>
      )}
      {tab === "networks" && (
        <small className="assetHint">
          {tr("Можно забыть отключённые сети. Пароли не запрашиваем.")}
        </small>
      )}
      {tab === "access" && (
        <>
          <small className="assetHint">
            {tr(
              "Здесь можно отозвать личное разрешение приложения. Для классических программ действует общая настройка.",
            )}
          </small>
          <div className="permissionChoice">
            <label>
              <input
                type="checkbox"
                role="switch"
                checked={watch}
                disabled={working}
                onChange={() => {
                  if (watch) {
                    localStorage.removeItem(historyKey);
                    toggle(false);
                    flag([]);
                  } else toggle(true);
                }}
              />
              {tr("Сравнивать при следующих проверках")}
            </label>
            {seen && (
              <small>
                {tr("Последняя проверка")} {date(seen)}
              </small>
            )}
          </div>
          {watch && (
            <small>
              {tr(
                "Сохраняются только локальные отпечатки имён и состояния. Дата проверки не является датой выдачи права.",
              )}
            </small>
          )}
        </>
      )}
      {error && (
        <small className="warn" role="alert">
          {error} <HelpLink />
        </small>
      )}
      {tab === "networks" && wifi?.denied && (
        <small className="warn">
          {tr(
            "Windows ограничила доступ. Для статуса текущей сети может понадобиться разрешение на местоположение.",
          )}
        </small>
      )}
      <ScrollBox label={privacyTabs()[tab]}>
        {working ? (
          <div className="empty" role="status">
            {tr("Получаем сведения…")}
          </div>
        ) : error ? (
          <div className="empty">{tr("Нет данных")}</div>
        ) : tab === "networks" ? (
          <>
            {profiles.slice(0, limit).map((w) => (
              <div key={w.id} className="line privacyEntry">
                <span className="text">
                  <b>{w.name}</b>
                  <small className="factLine">
                    <span>{w.adapter}</span>
                    {w.managed && <span>{tr("Политика организации")}</span>}
                  </small>
                </span>
                <b>
                  {w.connected == null
                    ? tr("Нет данных")
                    : w.connected
                      ? tr("Подключено")
                      : tr("Сохранено")}
                </b>
                {w.removable && (
                  <button
                    className="soft"
                    aria-label={actionName(w) + " " + w.name}
                    onClick={() => confirm(w)}
                  >
                    {actionName(w)}
                  </button>
                )}
              </div>
            ))}
            {!profiles.length && (
              <div className="empty">
                {wifi?.unavailable
                  ? tr("Адаптер Wi-Fi или системная служба недоступны.")
                  : tr("Нет записей")}
              </div>
            )}
          </>
        ) : tab === "recent" ? (
          <>
            {recent.slice(0, limit).map((r) => (
              <div key={r.id} className="line recentRow">
                <span className="text">
                  <b>{r.name}</b>
                  <small title={r.target}>{r.target}</small>
                </span>
                {!!r.modified && <small>{date(r.modified)}</small>}
                <button
                  className="link"
                  disabled={r.locked}
                  onClick={() => ask(r)}
                >
                  {r.locked ? tr("Защищено") : tr("Убрать из списка")}
                </button>
              </div>
            ))}
            {!recent.length && <div className="empty">{tr("Нет записей")}</div>}
          </>
        ) : (
          <>
            {rows.slice(0, limit).map((r, i) => (
              <div className="line permissionRow privacyEntry" key={i}>
                <span className="text">
                  <b title={r.app}>
                    {r.desktop ? r.app.split("\\").at(-1) : r.app}
                  </b>
                  {r.desktop && <small title={r.app}>{r.app}</small>}
                  {changes.includes(r.group + "/" + r.app) && (
                    <small>
                      {tr("Доступ появился после предыдущей проверки")}
                    </small>
                  )}
                </span>
                <b>{states[r.status] ?? tr("Нет данных")}</b>
                {r.action && (
                  <button
                    className="soft"
                    aria-label={actionName(r) + " " + r.app}
                    onClick={() => confirm(r)}
                  >
                    {actionName(r)}
                  </button>
                )}
              </div>
            ))}
            {!rows.length && (
              <div className="empty">
                {permissionsData?.missing.includes(filter)
                  ? tr("Нет данных")
                  : tr("Нет записей")}
              </div>
            )}
          </>
        )}
        {(tab === "access" ? rows : tab === "networks" ? profiles : recent)
          .length > limit && (
          <button className="soft" onClick={() => more(limit + 80)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
      {choice && (
        <Sheet
          title={actionName(choice) + "?"}
          close={() => review(undefined)}
          busy={working}
          actions={
            <>
              <button
                className="soft"
                disabled={working}
                onClick={() => review(undefined)}
              >
                {failure ? tr("Закрыть") : tr("Отмена")}
              </button>
              {!failure && (
                <button
                  className="soft accent"
                  disabled={working}
                  onClick={apply}
                >
                  {actionName(choice)}
                </button>
              )}
            </>
          }
        >
          <div className="line">
            <span className="text">
              <b>{"adapter" in choice ? choice.name : choice.app}</b>
              <small>
                {"adapter" in choice ? choice.adapter : menu[choice.group]}
              </small>
            </span>
          </div>
          <p>
            {"adapter" in choice
              ? tr("При повторном подключении может понадобиться пароль.")
              : choice.action === "revoke"
                ? tr(
                    "Изменим разрешение для этой учётной записи. Вернуть доступ здесь можно до выхода из CleanMyWindows.",
                  )
                : tr(
                    "Вернём приложению прежнее разрешение для этой учётной записи.",
                  )}
          </p>
          {!("adapter" in choice) && (
            <small>
              {tr(
                "Чтобы изменение вступило в силу, может понадобиться перезапуск программы.",
              )}
            </small>
          )}
          {failure && (
            <p role="alert" className="warn">
              {failure}
            </p>
          )}
        </Sheet>
      )}
      {pending && (
        <Sheet
          title={tr("Убрать ярлык из недавних?")}
          close={() => ask(undefined)}
          busy={working}
          actions={
            <>
              <button
                className="soft"
                disabled={working}
                onClick={() => ask(undefined)}
              >
                {tr("Отмена")}
              </button>
              <button
                className="soft accent"
                disabled={working}
                onClick={remove}
              >
                {tr("Убрать из списка")}
              </button>
            </>
          }
        >
          <p>{tr("Документ или программа останется на месте.")}</p>
          <div className="pathText">{pending.target}</div>
        </Sheet>
      )}
    </>
  );
}
