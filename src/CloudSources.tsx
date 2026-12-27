import { useEffect, useState } from "react";
import { call } from "./api";
import { Sheet } from "./Safety";
import { Select } from "./Controls";
import { FolderGlyph } from "./StorageArt";
import { ChevronRight, FolderPlus, RefreshCw, Check } from "./Glyphs";
import { tr } from "./i18n";

export type CloudAccount = {
  id: string;
  provider: string;
  kind: string;
  root: string;
  name: string;
  available: boolean;
  active?: boolean;
  manual: boolean;
  release: boolean;
};
export function accountName(a?: CloudAccount) {
  if (!a) return tr("Папки на этом ПК");
  const kind: Record<string, string> = {
    personal: tr("Личный"),
    business: tr("Рабочий"),
    stream: tr("Потоковый режим"),
    mirror: tr("Зеркало"),
  };
  return [a.provider, kind[a.kind] ?? (a.name === a.provider ? "" : a.name)]
    .filter(Boolean)
    .join("  ");
}
export function CloudSources({
  current,
  scan,
  compact = false,
}: {
  current?: CloudAccount;
  scan: (a: CloudAccount) => void;
  compact?: boolean;
}) {
  const [open, show] = useState(false),
    [list, set] = useState<CloudAccount[]>([]),
    [busy, wait] = useState(false),
    [error, warn] = useState(""),
    [manual, configure] = useState(false),
    [mode, pick] = useState("stream");
  async function read() {
    wait(true);
    warn("");
    try {
      set(await call("cloud_sources"));
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (open) void read();
  }, [open]);
  function choose(item: CloudAccount) {
    show(false);
    scan(item);
  }
  async function add() {
    wait(true);
    warn("");
    try {
      const selected = await call<CloudAccount | null>("cloud_pick", { mode });
      if (selected) choose(selected);
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className={compact ? "hint" : "soft cloudPick"}
        onClick={() => {
          configure(false);
          show(true);
        }}
        aria-label={tr("Выбрать облачную папку")}
        title={current?.root}
      >
        {!compact && <FolderGlyph size={17} />}
        <span>{compact ? tr("Облачные папки") : tr("Сменить папку")}</span>
        <ChevronRight size={16} />
      </button>
      {open && (
        <Sheet
          title={manual ? tr("Указать папку вручную") : tr("Облачные папки")}
          close={() => show(false)}
          busy={busy}
          wide
          actions={
            <>
              <button
                className="link"
                style={{ marginRight: "auto", alignSelf: "center" }}
                disabled={busy}
                onClick={() => configure(!manual)}
              >
                {manual ? tr("К списку") : tr("Указать папку вручную")}
              </button>
              {!manual && (
                <button
                  className="soft iconKey"
                  aria-label={tr("Обновить список")}
                  disabled={busy}
                  onClick={read}
                >
                  <RefreshCw size={17} className={busy ? "spin" : ""} />
                </button>
              )}
              <button
                className="soft"
                onClick={() => show(false)}
                disabled={busy}
              >
                {tr("Отмена")}
              </button>
            </>
          }
        >
          {!manual ? (
            <>
              <p>
                {tr(
                  "Выберите папку для проверки. Приложение прочитает имена и сведения о файлах. Оригиналы останутся в облаке.",
                )}
              </p>
              {list.map((a) => (
                <button
                  key={a.id}
                  className="line cloudSource"
                  disabled={!a.available || busy}
                  title={a.root}
                  onClick={() => choose(a)}
                >
                  <FolderGlyph size={26} />
                  <span className="text">
                    <b>{accountName(a)}</b>
                    <small>{a.root}</small>
                  </span>
                  <small>
                    {!a.available
                      ? tr("Недоступно")
                      : a.active === false
                        ? tr("Клиент не запущен")
                        : a.release
                          ? tr("Можно освободить место")
                          : tr("Только чтение")}
                  </small>
                  {a.id === current?.id ? (
                    <Check size={17} />
                  ) : (
                    <ChevronRight size={17} />
                  )}
                </button>
              ))}
              {!list.length && (
                <p>
                  {busy
                    ? tr("Получаем сведения…")
                    : tr("Windows не сообщила о папках синхронизации.")}
                </p>
              )}
            </>
          ) : (
            <>
              <p>
                {tr(
                  "Нужная папка может быть на виртуальном диске. Выберите её в Проводнике. В этом режиме доступны только список и карта до закрытия приложения.",
                )}
              </p>
              <div className="tools cloudManual">
                <Select
                  label={tr("Тип синхронизации")}
                  value={mode}
                  change={pick}
                  options={{
                    stream: tr("Google Drive с потоковым доступом"),
                    mirror: tr("Копия Google Drive"),
                    icloud: "iCloud Drive",
                    dropbox: "Dropbox",
                  }}
                />
                <button className="soft" disabled={busy} onClick={add}>
                  <FolderPlus size={16} />
                  {tr("Выбрать папку")}
                </button>
              </div>
            </>
          )}
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
        </Sheet>
      )}
    </>
  );
}
