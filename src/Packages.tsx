import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Download,
  PackageCheck,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { call, date } from "./api";
import { tr } from "./i18n";
import { Sheet, Protect, type Rule } from "./Safety";
import { ScrollBox } from "./Controls";

export type Upgrade = {
  name: string;
  id: string;
  installed: string;
  available: string;
  source: string;
};
export type Inventory = { token: string; packages: Upgrade[]; skipped: number };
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
              r.product.toLowerCase() === p.id.toLowerCase()) ||
              (!r.scope &&
                r.label.trim().toLowerCase() === p.name.trim().toLowerCase())),
        ),
    ),
  };
  return { list: visible, scan, error, checking, checked, install };
}
export type Packages = ReturnType<typeof usePackages>;
export function VersionLine({ upgrade: p }: { upgrade: Upgrade }) {
  return (
    <span className="text">
      <b>{p.name}</b>
      <small>
        {p.id} · {p.source}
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
  packages,
  done,
  lock,
}: {
  packages: Packages;
  done: (p: Upgrade, result: string) => void;
  lock: (active: boolean) => void;
}) {
  const { list, error, checking, checked } = packages;
  const [query, search] = useState("");
  const [item, pick] = useState<Upgrade>();
  const [busy, working] = useState(false);
  const [result, report] = useState("");
  const [limit, more] = useState(60);
  const rows = (list?.packages ?? []).filter((p) =>
    (p.name + " " + p.id).toLowerCase().includes(query.trim().toLowerCase()),
  );
  useEffect(() => more(60), [query]);
  async function install() {
    if (!item || busy) return;
    lock(true);
    working(true);
    try {
      const status = await packages.install(item);
      report(status);
      done(item, status);
    } catch (e) {
      report(String(e));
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
          {list ? " · " + list.packages.length : ""}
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
        <small>
          {tr("Проверено · ")}
          {date(checked)}
          {tr(" · Пропущено: ")}
          {list.skipped}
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
          <div key={p.id} className="line">
            <PackageCheck size={22} />
            <VersionLine upgrade={p} />
            <Protect packageId={p.id} label={p.name + " · " + p.id} />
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
