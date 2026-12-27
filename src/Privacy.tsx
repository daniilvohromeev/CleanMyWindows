import { HelpLink } from "./Help";
import { useEffect, useRef, useState } from "react";
import { call, date } from "./api";
import { tr, locale } from "./i18n";
import { ArrowUpRight, RefreshCw, Search } from "./Glyphs";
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
  name: string;
  adapter: string;
  connected: boolean | null;
  managed: boolean;
};
type Permission = {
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
  launch,
  record,
  notify,
}: {
  tab: PrivacyTab;
  launch: (page: string) => void;
  record: (title: string, detail: string) => void;
  notify: (msg: unknown) => void;
}) {
  const [wifi, networks] = useState<WiFi>(),
    [list, show] = useState<Entry[]>([]),
    [permissionsData, load] = useState<Access>();
  const [filter, pick] = useState(tab === "access" ? "camera" : "all");
  const [query, search] = useState("");
  const [pending, ask] = useState<Entry>();
  const [working, lock] = useState(true),
    [error, warn] = useState("");
  const [watch, toggle] = useState(
    () => localStorage.getItem(historyKey) !== null,
  );
  const [changes, flag] = useState<string[]>([]),
    [seen, time] = useState<number>();
  const [limit, more] = useState(80);
  const seq = useRef(0);
  async function read(observe = watch, reset = false) {
    const ticket = ++seq.current;
    lock(true);
    warn("");
    try {
      if (tab === "recent") show(await call<Entry[]>("recent_list"));
      if (tab === "networks") networks(await call<WiFi>("wifi_profiles"));
      if (tab === "access") {
        const data = await call<Access>("permissions_list");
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
  const opened = useRef(false);
  useEffect(() => {
    void read();
    const back = () => {
      if (opened.current) {
        opened.current = false;
        void read();
      }
    };
    window.addEventListener("focus", back);
    return () => {
      ++seq.current;
      window.removeEventListener("focus", back);
    };
  }, [tab, watch]);
  function manage(page: string) {
    opened.current = true;
    launch(page);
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
        {tab !== "recent" && (
          <button
            className="soft"
            onClick={() => manage(tab === "access" ? filter : "wifi")}
          >
            {tr("Управлять в Windows")}
            <ArrowUpRight size={16} />
          </button>
        )}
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
          {tr(
            "Показаны сохранённые профили Wi-Fi. Пароли не запрашиваются. Забыть сеть можно в Windows.",
          )}
        </small>
      )}
      {tab === "access" && (
        <>
          <small className="assetHint">
            {tr(
              "Здесь видны локальные настройки доступа. Общие правила Windows могут изменить результат. Для некоторых обычных приложений состояние неизвестно.",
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
            {profiles.slice(0, limit).map((w, i) => (
              <div key={i} className="line">
                <span className="text">
                  <b>{w.name}</b>
                  <small>{w.adapter}</small>
                </span>
                {w.managed && <small>{tr("Политика организации")}</small>}
                <b>
                  {w.connected == null
                    ? tr("Нет данных")
                    : w.connected
                      ? tr("Подключено")
                      : tr("Сохранено")}
                </b>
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
              <div className="line permissionRow" key={i}>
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
