import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Info,
  FolderOpen,
  ClipboardCopy,
  BellRing,
  Download,
  PackageCheck,
  RefreshCw,
  Search,
  X,
} from "./Glyphs";
import { call, date } from "./api";
import { tr } from "./i18n";
import { Sheet, Protect, type Rule } from "./Safety";
import { Select, ScrollBox } from "./Controls";

export type Upgrade = {
  name: string;
  id: string;
  installed: string;
  available: string;
  source: string;
};
export type Inventory = {
  token: string;
  packages: Upgrade[];
  skipped: number;
  manual?: { label: string; reason: string }[];
};
export function usePackages(rules: Rule[]) {
  const [list, set] = useState<Inventory>();
  const [checking, load] = useState(false);
  const [error, warn] = useState("");
  const [checked, stamp] = useState<number>();
  const running = useRef(false);
  async function scan() {
    if (running.current) return;
    running.current = true;
    load(true);
    warn("");
    set(undefined);
    try {
      const result = await call<Inventory>("package_list");
      set(result);
      stamp(Date.now());
      return result;
    } catch (e) {
      warn(String(e));
    } finally {
      running.current = false;
      load(false);
    }
  }
  async function install(p: Upgrade) {
    if (!list || running.current)
      throw tr("Обновление изменилось. Повторите поиск.");
    running.current = true;
    try {
      const status = await call<string>("upgrade_package", {
        token: list.token,
        id: p.id,
      });
      set(
        (prev) =>
          prev && {
            ...prev,
            packages: prev.packages.filter((v) => v.id !== p.id),
          },
      );
      return status === "updated"
        ? tr("Версия подтверждена")
        : tr("Установщик завершён. Повторите проверку версии.");
    } finally {
      running.current = false;
    }
  }
  const visible = list && {
    ...list,
    packages: list.packages.filter(
      (p) =>
        !rules.some(
          (r) =>
            r.product &&
            (((!r.scope || r.scope === "updates") &&
              (!r.version || r.version === p.available) &&
              r.product.toLowerCase() === p.id.toLowerCase()) ||
              (!r.scope &&
                r.label.trim().toLowerCase() === p.name.trim().toLowerCase())),
        ),
    ),
  };
  return { list: visible, scan, error, checking, checked, install };
}
export type Packages = ReturnType<typeof usePackages>;
export function VersionLine({
  upgrade: p,
  showName = true,
}: {
  upgrade: Upgrade;
  showName?: boolean;
}) {
  return (
    <span className="text">
      {showName && <b>{p.name}</b>}
      <small className="appMeta">
        <span>{p.id}</span>
        <span>{p.source}</span>
      </small>
      <span className="versionPair">
        {p.installed}
        <ArrowRight size={14} />
        {p.available}
      </span>
    </span>
  );
}
export function PackageScreen({
  initial,
  packages,
  done,
  lock,
}: {
  initial?: string;
  packages: Packages;
  done: (p: Upgrade, result: string, success: boolean, elapsed: number) => void;
  lock: (active: boolean) => void;
}) {
  const { list, error, checking, checked } = packages;
  const [details, inspect] = useState<Upgrade>();
  const [selected, select] = useState(new Set<string>());
  const [order, sort] = useState("name");
  const [batch, queue] = useState<Upgrade[]>();
  const [manual, showManual] = useState(false);
  useEffect(() => select(new Set()), [list?.token]);
  const [query, search] = useState(initial || "");
  const [item, pick] = useState<Upgrade>();
  const [busy, working] = useState(false);
  const [result, report] = useState("");
  const [limit, more] = useState(60);
  const rows = (list?.packages ?? [])
    .filter((p) =>
      (p.name + " " + p.id + " " + p.installed + " " + p.available)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      (order === "name"
        ? a.name
        : order === "id"
          ? a.id
          : a.available
      ).localeCompare(
        order === "name" ? b.name : order === "id" ? b.id : b.available,
        undefined,
        { numeric: true },
      ),
    );
  // Keep the user's marks across searches, but review only the matching set.
  const chosen = rows.filter((p) => selected.has(p.id));
  const hidden =
    (list?.packages ?? []).filter((p) => selected.has(p.id)).length -
    chosen.length;
  useEffect(() => more(60), [query]);
  async function install() {
    if (!item || busy) return;
    lock(true);
    working(true);
    const start = performance.now();
    try {
      const status = await packages.install(item);
      report(status);
      done(
        item,
        status,
        status === tr("Версия подтверждена"),
        performance.now() - start,
      );
    } catch (e) {
      report(String(e));
      done(item, String(e), false, performance.now() - start);
    } finally {
      lock(false);
      working(false);
    }
  }
  return (
    <>
      <div className="tools">
        <b>
          {tr("Обновления WinGet")}
          {list && (
            <>
              {" "}
              <span className="quantity">{rows.length}</span>
            </>
          )}
        </b>
        {list && (
          <label className="search">
            <Search size={16} />
            <input
              aria-label={tr("Поиск программ")}
              placeholder={tr("Поиск программ")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <button
                aria-label={tr("Очистить поиск")}
                onClick={() => search("")}
              >
                <X size={15} />
              </button>
            )}
          </label>
        )}
        {list && (
          <Select
            label={tr("Сортировка")}
            options={{
              name: tr("По имени"),
              id: "ID",
              available: tr("По версии"),
            }}
            value={order}
            change={sort}
          />
        )}
        <button
          className="soft accent"
          disabled={checking || busy}
          onClick={() => packages.scan()}
        >
          <RefreshCw size={15} className={checking ? "spin" : ""} />
          {checked ? tr("Проверить снова") : tr("Проверить")}
        </button>
      </div>
      <small>
        {tr(
          "Запрос к источнику winget. Показываем только однозначные совпадения с известной версией.",
        )}
      </small>
      {list && checked && (
        <small className="factLine">
          <span>
            {tr("Проверено ")}
            {date(checked)}
          </span>
          {list.skipped > 0 && (
            <span>
              {tr("Пропущено ")}
              {list.skipped}
            </span>
          )}
          {hidden > 0 && (
            <span>
              {tr("Скрыто фильтром")} <span className="quantity">{hidden}</span>
            </span>
          )}
        </small>
      )}
      <ScrollBox label={tr("Обновления WinGet")}>
        {!rows.length && (
          <div className="empty visualScan">
            <PackageCheck size={38} />
            <p>
              {error ||
                (checking
                  ? tr("Проверяем обновления…")
                  : list
                    ? query
                      ? tr("Нет совпадений")
                      : tr("Подходящих обновлений не найдено")
                    : tr(
                        "Нажмите «Проверить», чтобы найти обновления программ через диспетчер пакетов Windows.",
                      ))}
            </p>
          </div>
        )}
        {rows.slice(0, limit).map((p) => (
          <div key={p.id} className="line upgradeRow">
            <input
              type="checkbox"
              checked={selected.has(p.id)}
              onChange={() => {
                const s = new Set(selected);
                if (s.has(p.id)) s.delete(p.id);
                else s.add(p.id);
                select(s);
              }}
              aria-label={tr("Выбрать обновление") + " " + p.name}
            />
            <PackageCheck size={22} />
            <VersionLine upgrade={p} />
            <button
              className="plain"
              aria-label={tr("Свойства") + " " + p.name}
              onClick={() => inspect(p)}
            >
              <Info size={17} />
            </button>
            <Protect
              available={p.available}
              packageId={p.id}
              label={p.name + " " + p.id}
            />
            <button
              className="soft"
              aria-label={tr("Обновить") + " " + p.name}
              onClick={() => {
                report("");
                pick(p);
              }}
            >
              <Download size={15} />
              {tr("Обновить")}
            </button>
          </div>
        ))}
        {rows.length > limit && (
          <button className="soft" onClick={() => more(limit + 60)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
      {list && (
        <footer className="packageActions">
          {!!list.manual?.length && (
            <button className="link" onClick={() => showManual(true)}>
              {tr("Проверить вручную")}{" "}
              <span className="quantity">{list.manual.length}</span>
            </button>
          )}
          {!!rows.length && (
            <button
              className="link"
              onClick={() => {
                const s = new Set(selected),
                  clear = rows.every((p) => s.has(p.id));
                for (const r of rows)
                  if (clear) s.delete(r.id);
                  else s.add(r.id);
                select(s);
              }}
            >
              {rows.every((p) => selected.has(p.id))
                ? tr("Снять выбор")
                : tr("Выбрать видимые")}
            </button>
          )}
          <button
            className="soft accent"
            disabled={!chosen.length || checking}
            onClick={() => queue(chosen)}
          >
            {tr("Обновить выбранные")}
            {!!chosen.length && (
              <>
                {" "}
                <span className="quantity">{chosen.length}</span>
              </>
            )}
          </button>
        </footer>
      )}
      {details && list && (
        <PackageCard
          item={details}
          token={list.token}
          close={() => inspect(undefined)}
        />
      )}
      {batch && (
        <UpgradeQueue
          items={batch}
          packages={packages}
          done={done}
          lock={lock}
          close={() => queue(undefined)}
        />
      )}
      {manual && (
        <Sheet
          title={tr("Проверить вручную")}
          wide
          close={() => showManual(false)}
        >
          <p>
            {tr(
              "Для этих строк нет однозначной версии или поддерживаемого источника. Установку через WinGet мы не предлагаем.",
            )}
          </p>
          {list?.manual?.map((row, i) => (
            <div className="line" key={i}>
              <Info size={18} />
              <span className="text">
                <b>{row.label}</b>
                <small>
                  {row.reason === "truncated"
                    ? tr("Строка обрезана")
                    : row.reason === "unknown"
                      ? tr("Неизвестная версия")
                      : row.reason === "source"
                        ? tr("Другой источник")
                        : tr("Не удалось распознать")}
                </small>
              </span>
            </div>
          ))}
        </Sheet>
      )}
      {item && (
        <Sheet
          title={tr("Обновить программу?")}
          close={() => pick(undefined)}
          busy={busy}
          actions={
            result ? undefined : (
              <>
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => pick(undefined)}
                >
                  {tr("Отмена")}
                </button>
                <button
                  className="soft accent"
                  disabled={busy}
                  onClick={install}
                >
                  {busy ? tr("Устанавливаем…") : tr("Установить")}
                </button>
              </>
            )
          }
        >
          <div className="line">
            <VersionLine upgrade={item} />
          </div>
          <p role="status">
            {result ||
              tr(
                "Сохраните работу. После проверки ID и версии откроется установщик. Windows может запросить разрешение или перезапуск.",
              )}
          </p>
        </Sheet>
      )}
    </>
  );
}
type Description = {
  publisher: string;
  summary: string;
  release: string;
  url: string;
  bytes: number | null;
};
function PackageCard({
  item,
  token,
  close,
}: {
  item: Upgrade;
  token: string;
  close: () => void;
}) {
  const [details, set] = useState<Description>();
  const [error, warn] = useState("");
  const [copied, mark] = useState(false);
  const [app, match] = useState<{
    product: string;
    version: string;
    path: string;
  }>();
  useEffect(() => {
    let active = true;
    call<Description>("package_details", { id: item.id, token }).then(
      (d) => {
        if (active) set(d);
      },
      (e) => {
        if (active) warn(String(e));
      },
    );
    call<{ product: string; version: string; name: string; path: string }[]>(
      "registered_apps",
    )
      .then((products) => {
        const list = products.filter(
          (p) =>
            p.name.toLowerCase() === item.name.toLowerCase() &&
            p.version === item.installed &&
            p.path,
        );
        if (active && list.length === 1) match(list[0]);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item.id, token]);
  return (
    <Sheet title={item.name} close={close} wide>
      <div className="line">
        <PackageCheck size={23} />
        <VersionLine upgrade={item} showName={false} />
      </div>
      {details ? (
        <>
          <p className="factLine">
            <span>{details.publisher || tr("Издатель неизвестен")}</span>
            <span>
              {details.bytes
                ? Math.ceil(details.bytes / 1024 / 1024) + " " + tr("МБ")
                : tr("Размер неизвестен")}
            </span>
          </p>
          <p>{details.summary || tr("Описание отсутствует")}</p>
          {details.release &&
            ![item.name, item.available, details.summary].includes(
              details.release.trim(),
            ) && <p>{details.release}</p>}
          {details.url && (
            <div className="line">
              <span className="text">
                <b>{tr("Описание выпуска")}</b>
                <small className="selectable">{details.url}</small>
              </span>
              <button
                className="soft"
                onClick={() =>
                  navigator.clipboard.writeText(details.url).then(
                    () => mark(true),
                    () => warn(tr("Не удалось скопировать ссылку")),
                  )
                }
              >
                <ClipboardCopy size={16} />
                {copied ? tr("Скопировано") : tr("Копировать ссылку")}
              </button>
            </div>
          )}
        </>
      ) : (
        !error && <p>{tr("Получаем сведения…")}</p>
      )}
      {app && (
        <div className="line">
          <span className="text">
            <b>{tr("Установленные")}</b>
            <small>{app.path}</small>
          </span>
          <button
            className="soft"
            onClick={() =>
              call("app_open", {
                id: app.product,
                version: app.version,
                launch: false,
              }).catch((e) => warn(String(e)))
            }
          >
            <FolderOpen size={16} />
            {tr("Папка")}
          </button>
        </div>
      )}
      {error && <p className="warn">{error}</p>}
    </Sheet>
  );
}
type BatchStatus = { result: string; failed: boolean };
function UpgradeQueue({
  items,
  packages,
  close,
  done,
  lock,
}: {
  items: Upgrade[];
  packages: Packages;
  close: () => void;
  done: (p: Upgrade, result: string, success: boolean, elapsed: number) => void;
  lock: (v: boolean) => void;
}) {
  const [results, set] = useState<Record<string, BatchStatus>>({});
  const [current, run] = useState("");
  const [attempted, tried] = useState(false);
  const stop = useRef(false);
  const [stopping, halt] = useState(false);
  const remaining = items.filter((p) => !results[p.id] || results[p.id].failed);
  async function start() {
    if (current || !remaining.length) return;
    stop.current = false;
    halt(false);
    tried(true);
    lock(true);
    try {
      for (const p of remaining) {
        if (stop.current) break;
        run(p.id);
        const started = performance.now();
        let status: BatchStatus;
        try {
          status = { result: await packages.install(p), failed: false };
        } catch (e) {
          status = { result: String(e), failed: true };
        }
        set((prev) => ({ ...prev, [p.id]: status }));
        done(
          p,
          status.result,
          !status.failed && status.result === tr("Версия подтверждена"),
          performance.now() - started,
        );
      }
    } finally {
      lock(false);
      run("");
    }
  }
  return (
    <Sheet
      title={tr("Очередь обновлений")}
      close={close}
      wide
      busy={!!current}
      actions={
        current ? (
          <button
            className="soft"
            disabled={stopping}
            onClick={() => {
              stop.current = true;
              halt(true);
            }}
          >
            {stopping
              ? tr("Остановка после текущей установки")
              : tr("Остановить после текущей")}
          </button>
        ) : (
          <>
            <button className="soft" onClick={close}>
              {attempted ? tr("Готово") : tr("Отмена")}
            </button>
            {remaining.length > 0 && (
              <button className="soft accent" onClick={start}>
                {attempted ? tr("Повторить оставшиеся") : tr("Установить")}{" "}
                {remaining.length}
              </button>
            )}
          </>
        )
      }
    >
      {!attempted && (
        <p>
          {tr(
            "Сохраните работу. Проверим каждую версию перед запуском. Установщики будут открываться по одному.",
          )}
        </p>
      )}
      {items.map((p) => (
        <div key={p.id} className="line">
          <VersionLine upgrade={p} />
          <small
            className={"batchState" + (results[p.id]?.failed ? " warn" : "")}
          >
            {current === p.id
              ? tr("Устанавливаем…")
              : (results[p.id]?.result ?? tr("Ожидает проверки"))}
          </small>
        </div>
      ))}
    </Sheet>
  );
}
export function usePackageAlerts(
  rules: Rule[],
  announce: (count: number) => void,
) {
  const [enabled, set] = useState(
    () => localStorage.getItem("cmw.upgradeAlerts") === "1",
  );
  const [error, warn] = useState("");
  const live = useRef({ rules, announce });
  live.current = { rules, announce };
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    async function read() {
      if (
        Number(localStorage.getItem("cmw.upgradeLast")) + 86400000 >
        Date.now()
      )
        return;
      try {
        const items = await call<Upgrade[]>("package_alerts");
        if (!current) return;
        const previous = JSON.parse(
          localStorage.getItem("cmw.upgradeSeen") || "[]",
        ) as string[];
        const ids = items
          .filter(
            (p) =>
              !live.current.rules.some(
                (r) =>
                  r.product === p.id &&
                  (!r.version || r.version === p.available),
              ),
          )
          .map((p) => p.source + "|" + p.id + "|" + p.available);
        const fresh = ids.filter((id) => !previous.includes(id));
        if (fresh.length) live.current.announce(fresh.length);
        localStorage.setItem("cmw.upgradeSeen", JSON.stringify(ids));
        localStorage.setItem("cmw.upgradeLast", String(Date.now()));
        warn("");
      } catch (e) {
        if (current) warn(String(e));
      }
    }
    void read();
    const timer = setInterval(() => void read(), 3600000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [enabled]);
  return (
    <div className="line">
      <BellRing size={21} />
      <span className="text">
        <b>{tr("Уведомлять о версиях программ")}</b>
        <small>
          {tr(
            "Проверять WinGet раз в сутки, пока CleanMyWindows открыт. Установка только после подтверждения.",
          )}
        </small>
        {error && <small className="warn">{error}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-label={tr("Уведомлять о версиях программ")}
        checked={enabled}
        onChange={() => {
          set(!enabled);
          localStorage.setItem("cmw.upgradeAlerts", enabled ? "0" : "1");
          if (enabled) warn("");
        }}
      />
    </div>
  );
}
