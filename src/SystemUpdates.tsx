import { useEffect, useRef, useState } from "react";
import { call, size } from "./api";
import { tr } from "./i18n";
import { Sheet } from "./Safety";
import { Layers, Boxes, RefreshCw, Search, X, CheckCircle2 } from "./Glyphs";
import type { Inventory } from "./Packages";

export type UpdateKind = "windows" | "updates";
export type UpdateProps = {
  initial?: UpdateKind;
  filter?: string;
  lock: (busy: boolean) => void;
  done: (
    source: string,
    detail: string,
    confirmed: boolean,
    elapsed: number,
  ) => void;
};
type SystemUpdate = {
  id: string;
  title: string;
  revision: number;
  downloaded: boolean;
  bytes: number;
  reason: string;
  terms: string;
};
type SystemCatalog = {
  available: number;
  updates: SystemUpdate[];
  token: string;
  cached: boolean;
};
type Entry = {
  id: string;
  title: string;
  detail: string;
  terms?: string;
  bytes?: number;
  reason?: string;
};
type Review = {
  token: string;
  rows: Entry[];
  cached?: boolean;
  skipped: number;
};
async function scan(system: boolean): Promise<Review> {
  if (system) {
    const status = await call<SystemCatalog>("update_status");
    return {
      token: status.token,
      cached: status.cached,
      skipped: Math.max(0, status.available - status.updates.length),
      rows: status.updates.map((u) => ({
        id: u.id,
        title: u.title,
        bytes: u.bytes,
        terms: u.terms,
        reason: u.reason,
        detail:
          u.reason === "interactive"
            ? tr("Фоновая установка недоступна")
            : u.reason === "terms"
              ? tr("Условия лицензии недоступны")
              : u.downloaded
                ? tr("Уже загружено")
                : tr("Доступно для загрузки"),
      })),
    };
  }
  const store = await call<Inventory>("store_status");
  return {
    token: store.token,
    skipped: store.skipped,
    rows: store.packages.map((p) => ({
      id: p.id,
      title: p.name,
      detail: p.installed + " → " + p.available,
    })),
  };
}

export function UpdateSource({
  kind,
  initial,
  filter,
  lock,
  done,
}: UpdateProps & { kind: UpdateKind }) {
  const system = kind === "windows";
  const label = system ? tr("Центр обновления Windows") : "Microsoft Store";
  const [inventory, set] = useState<Review>();
  const [checking, load] = useState(false);
  const [query, search] = useState(system ? "" : (filter ?? ""));
  const [selected, review] = useState<Entry>();
  const [accepted, approve] = useState(false);
  const [working, run] = useState(false);
  const [error, warn] = useState("");
  const [result, report] = useState<{ confirmed: boolean; message: string }>();
  const started = useRef(false);
  async function check() {
    if (checking || working) return;
    warn("");
    load(true);
    set(undefined);
    try {
      set(await scan(system));
    } catch (e) {
      warn(
        system
          ? tr("Не удалось проверить обновления Windows. Повторите позже.")
          : String(e),
      );
    } finally {
      load(false);
    }
  }
  useEffect(() => {
    if (initial === kind && !started.current) {
      started.current = true;
      void check();
    }
  }, [kind, initial]);
  const rows =
    inventory?.rows.filter((r) =>
      (r.title + " " + r.id).toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  function close() {
    if (!working) {
      review(undefined);
      approve(false);
      report(undefined);
    }
  }
  async function install() {
    if (
      !inventory ||
      !selected ||
      selected.reason ||
      (selected.terms && !accepted) ||
      working ||
      result
    )
      return;
    const start = performance.now();
    lock(true);
    run(true);
    let ok = false;
    let message = "";
    try {
      const data = { id: selected.id, token: inventory.token };
      const response = system
        ? await call<string>("update_apply", { ...data, accept: accepted })
        : await call<string>("store_apply", data);
      ok = ["installed", "restart", "updated"].includes(response);
      message =
        response === "restart"
          ? tr(
              "Обновление установлено. Для завершения перезагрузите компьютер, когда будет удобно.",
            )
          : ok
            ? tr("Обновление установлено")
            : tr("Версию подтвердить не удалось. Повторите проверку.");
      set({
        ...inventory,
        rows: inventory.rows.filter((r) => r.id !== selected.id),
      });
    } catch (e) {
      message = String(e);
    } finally {
      run(false);
      lock(false);
      report({ confirmed: ok, message });
      done(
        label,
        selected.title + "  " + message,
        ok,
        performance.now() - start,
      );
    }
  }
  const Icon = system ? Layers : Boxes;
  return (
    <>
      <div className="line updateSource">
        <Icon size={22} />
        <div className="text">
          <b>{label}</b>
          <small>
            {checking
              ? tr("Проверяем обновления…")
              : inventory
                ? inventory.cached
                  ? tr("По данным с этого компьютера")
                  : tr("Проверка завершена")
                : system
                  ? tr("Исправления и обновления системы")
                  : tr("Обновления приложений магазина через WinGet")}
          </small>
        </div>
        {inventory && <b className="readout">{inventory.rows.length}</b>}
        <button
          className="soft"
          aria-label={tr("Проверить") + " " + label}
          onClick={check}
          disabled={checking || working}
        >
          <RefreshCw size={16} className={checking ? "spin" : ""} />
          {tr("Проверить")}
        </button>
      </div>
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
      {inventory && (
        <>
          {((filter && !system) || inventory.rows.length > 6) && (
            <div className="tools updateFilter">
              <label className="search">
                <Search size={16} />
                <input
                  value={query}
                  placeholder={tr("Поиск")}
                  aria-label={tr("Поиск") + " " + label}
                  onChange={(e) => search(e.target.value)}
                />
                {!!query && (
                  <button
                    className="plain"
                    aria-label={tr("Очистить поиск")}
                    onClick={() => search("")}
                  >
                    <X size={15} />
                  </button>
                )}
              </label>
            </div>
          )}
          {rows.map((u) => (
            <div key={u.id} className="line componentUpdate">
              <span className="text">
                <b title={u.title}>{u.title}</b>
                <small>{u.detail}</small>
              </span>
              {!!u.bytes && <b>{size(u.bytes)}</b>}
              {!u.reason && (
                <button
                  className="soft"
                  aria-label={tr("Установить") + " " + u.title}
                  onClick={() => review(u)}
                >
                  {tr("Установить")}
                </button>
              )}
            </div>
          ))}
          {!rows.length && (
            <p>
              {query
                ? tr("Совпадений нет")
                : inventory.skipped
                  ? tr("Нет обновлений с подтверждённой версией")
                  : tr("Доступных обновлений нет")}
            </p>
          )}
          {inventory.skipped > 0 && (
            <p>
              {tr("Пропущено ")}
              {inventory.skipped}
            </p>
          )}
        </>
      )}
      {selected && (
        <Sheet
          title={label}
          close={close}
          busy={working}
          actions={
            result ? (
              <button className="soft accent" onClick={close}>
                {tr("Готово")}
              </button>
            ) : (
              <>
                <button className="soft" disabled={working} onClick={close}>
                  {tr("Отмена")}
                </button>
                <button
                  className="soft accent"
                  disabled={working || (!!selected.terms && !accepted)}
                  onClick={install}
                >
                  {working ? tr("Устанавливаем…") : tr("Установить")}
                </button>
              </>
            )
          }
        >
          <div className="line componentUpdate">
            <Icon size={24} />
            <span className="text">
              <b>{selected.title}</b>
              <small>
                {system
                  ? selected.detail
                  : selected.id + "  " + selected.detail}
              </small>
            </span>
            {!!selected.bytes && <b>{size(selected.bytes)}</b>}
          </div>
          {result ? (
            <div
              className={"line " + (result.confirmed ? "" : "warn")}
              role="status"
            >
              {result.confirmed && <CheckCircle2 size={20} />}
              <span>{result.message}</span>
            </div>
          ) : (
            <>
              <p>
                {system
                  ? tr(
                      "Windows запросит права администратора. Компьютер не перезагрузится автоматически.",
                    )
                  : tr("Сохраните работу и закройте обновляемое приложение.")}
              </p>
              {!!selected.terms && (
                <>
                  <div className="updateTerms" tabIndex={0}>
                    {selected.terms}
                  </div>
                  <label className="line">
                    <input
                      type="checkbox"
                      checked={accepted}
                      disabled={working}
                      onChange={(e) => approve(e.target.checked)}
                    />
                    {tr("Принимаю условия лицензии")}
                  </label>
                </>
              )}
              {working && (
                <p role="status">
                  {tr(
                    "Оставьте CleanMyWindows открытым до завершения установки.",
                  )}
                </p>
              )}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
