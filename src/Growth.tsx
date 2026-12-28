import { createContext, useContext, useState } from "react";
import { History, ChevronRight } from "./Glyphs";
import { Sheet } from "./Safety";
import { call, size } from "./api";
import { tr, locale } from "./i18n";
import { FolderGlyph } from "./StorageArt";
import type { MonitorController } from "./monitoring";

const date = (v: number) =>
  new Date(v).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
type Change = {
  path: string;
  before: number;
  after: number;
  delta: number;
  id: number;
};
type Growth = {
  current: number;
  previous: number | null;
  free: number;
  old_free: number | null;
  tracked: number;
  omitted: number;
  partial: boolean;
  changes: Change[];
};
export const HistoryPrefs = createContext<MonitorController | null>(null);
const amount = (n: number) =>
  (n > 0 ? "+" : n < 0 ? "−" : "") + size(Math.abs(n));
export function storeSnapshot(token: string) {
  return call<Growth>("disk_growth", { token, save: true });
}

export function GrowthButton({
  token,
  jump,
}: {
  token: string;
  jump: (id: number) => void;
}) {
  const prefs = useContext(HistoryPrefs);
  const [open, show] = useState(false);
  const [loading, busy] = useState(false);
  const [error, warn] = useState("");
  const [data, set] = useState<Growth>();
  const [filter, choose] = useState("all");
  const title = tr("Изменения на диске");
  async function compare() {
    warn("");
    busy(true);
    try {
      set(await storeSnapshot(token));
    } catch (e) {
      warn(String(e));
    } finally {
      busy(false);
    }
  }
  if (!prefs) return null;
  const enabled = prefs.opts.growth;
  const rows = data?.changes.filter(
    (c) => filter === "all" || (filter === "up" ? c.delta > 0 : c.delta < 0),
  );
  return (
    <>
      <button
        className="plain"
        title={title}
        aria-label={title}
        onClick={() => {
          show(true);
          set(undefined);
          warn("");
          choose("all");
          if (enabled) void compare();
        }}
      >
        <History size={17} />
      </button>
      {open && (
        <Sheet
          title={title}
          wide
          close={() => show(false)}
          busy={loading || prefs.pending}
          actions={
            <>
              <button
                className="soft"
                disabled={loading || prefs.pending}
                onClick={() => show(false)}
              >
                {enabled ? tr("Готово") : tr("Отмена")}
              </button>
              {(!enabled || error) && (
                <button
                  className="soft accent"
                  disabled={loading || prefs.pending}
                  onClick={async () => {
                    if (!enabled && !(await prefs.change({ growth: true })))
                      return;
                    await compare();
                  }}
                >
                  {enabled
                    ? tr("Повторить")
                    : tr("Включить и сохранить снимок")}
                </button>
              )}
            </>
          }
        >
          {!enabled && !data && (
            <p>
              {tr(
                "Сравнивайте размеры папок после каждого анализа. На этом компьютере останутся пути и размеры папок для двух последних проверок каждого источника. Имена отдельных файлов не сохраняются. Очистить историю можно в настройках.",
              )}
            </p>
          )}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          {loading && <p role="status">{tr("Получаем сведения…")}</p>}
          {data && (
            <>
              <div className="growthHeading">
                <span>
                  {data.previous ? date(data.previous) + " → " : ""}
                  {date(data.current)}
                </span>
                <b>
                  {tr("Папок в снимке") +
                    " " +
                    data.tracked.toLocaleString(locale())}
                </b>
              </div>
              {!data.previous ? (
                <p>
                  {tr(
                    "Первый снимок готов. Нажмите «Проверить снова» на карте, чтобы сравнить изменения.",
                  )}
                </p>
              ) : (
                <>
                  {data.old_free != null && (
                    <div className="line">
                      <span className="text">
                        <b>{tr("Свободное место на томе")}</b>
                        <small>
                          {size(data.old_free) + " → " + size(data.free)}
                        </small>
                      </span>
                      <b>{amount(data.free - data.old_free)}</b>
                    </div>
                  )}
                  <div className="tabs growthTabs">
                    {Object.entries({
                      all: tr("Все изменения"),
                      up: tr("Заняли больше"),
                      down: tr("Заняли меньше"),
                    }).map(([k, t]) => (
                      <button
                        key={k}
                        className={filter === k ? "on" : ""}
                        onClick={() => choose(k)}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                  <p>
                    {tr(
                      "Сравниваем файлы в самой папке. Вложенные папки учитываются отдельно.",
                    )}
                  </p>
                  {rows?.map((c) => (
                    <button
                      className="line drivePick"
                      key={c.path}
                      title={c.path}
                      onClick={() => {
                        show(false);
                        jump(c.id);
                      }}
                    >
                      <FolderGlyph size={24} />
                      <span className="text">
                        <b>{c.path}</b>
                        <small>{size(c.before) + " → " + size(c.after)}</small>
                      </span>
                      <b className="growthDelta">{amount(c.delta)}</b>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                  {!rows?.length && (
                    <p>{tr("В сопоставленных папках нет таких изменений.")}</p>
                  )}
                </>
              )}
              {data.partial && (
                <p className="growthNote factLine">
                  <span>{tr("Сравнение неполное")}</span>
                  {data.omitted > 0 && (
                    <span>
                      {tr("Пропущено папок")}{" "}
                      {data.omitted.toLocaleString(locale())}
                    </span>
                  )}
                  <span>
                    {tr("Лимит снимка")} {Number(4096).toLocaleString(locale())}
                  </span>
                </p>
              )}
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
