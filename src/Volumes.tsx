import { useEffect, useState } from "react";
import { call, date, size, sum, type Outcome } from "./api";
import { tr } from "./i18n";
import { Select } from "./Controls";
import { Sheet } from "./Safety";
import { DriveGlyph } from "./StorageArt";
import { ChevronRight, TrashRed, File } from "./Glyphs";
import type { Source } from "./Storage";
import { spaceStatus, type Options } from "./monitoring";

type Storage = {
  volume: Source;
  bin?: { bytes: number; count: number };
  analysis?: {
    groups: Record<string, number>;
    other: number;
    partial: boolean;
    time: number;
  };
};
function name(d: Source) {
  return d.drive.slice(0, 2) + " " + d.name;
}
export function VolumeWidget({
  drive,
  drives,
  opts,
  change,
  open,
}: {
  drive?: Source;
  drives: Source[];
  opts: Options;
  change: (id: string) => void;
  open: (key: string) => void;
}) {
  const [data, set] = useState<Storage>(),
    [error, warn] = useState("");
  const id = drive?.id;
  useEffect(() => {
    set(undefined);
    warn("");
    if (!id) return;
    let live = true;
    void call<Storage>("monitor_volume", { id })
      .then((v) => {
        if (live && v.volume.id === id) set(v);
      })
      .catch((e) => {
        if (live) warn(String(e));
      });
    return () => {
      live = false;
    };
  }, [id, drive?.free]);
  if (!drive) return <p>{tr("Нет доступных дисков")}</p>;
  const analysis = data?.analysis;
  const d = data?.volume || drive;
  const labels: Record<string, string> = {
    users: tr("Профили"),
    apps: tr("Приложения"),
    system: "Windows",
    bin: tr("Корзина Windows"),
    other: tr("Остальное и не проверено"),
  };
  const groups = {
    ...analysis?.groups,
    other: analysis?.other ?? d.total - d.free,
  };
  return (
    <div className="volumeInfo">
      <Select
        label={tr("Том в виджете")}
        options={Object.fromEntries(drives.map((d) => [d.id, name(d)]))}
        value={drive.id}
        change={change}
      />
      <div className="line">
        <DriveGlyph size={27} removable={d.removable} />
        <span className="text">
          <b>
            {tr("Свободно ")}
            {size(d.free)}
            {tr(" из ")}
            {size(d.total)}
          </b>
          {d.readonly && <small>{tr("Только чтение")}</small>}
          {spaceStatus(opts, d) && (
            <small className="lowSpace">{tr("Мало места на диске")}</small>
          )}
        </span>
      </div>
      {error && <small role="alert">{error}</small>}
      <div className="widgetUsage">
        {analysis && (
          <small>
            {tr("Оценка по карте")} {date(analysis.time)}
          </small>
        )}
        {analysis ? (
          Object.entries(groups)
            .filter(([, n]) => n > 0)
            .map(([k, n]) => (
              <div key={k}>
                <span>{labels[k]}</span>
                <b>{size(n)}</b>
              </div>
            ))
        ) : (
          <div>
            <span>{tr("Занято")}</span>
            <b>{size(d.total - d.free)}</b>
          </div>
        )}
        {analysis?.partial && <small>{tr("Неполный результат")}</small>}
        {!analysis && (
          <small>{tr("Для разбивки нужен анализ этого тома.")}</small>
        )}
      </div>
      {data?.bin && (
        <button className="widgetLine" onClick={() => open("bins/" + d.id)}>
          <span>{tr("Корзина Windows")}</span>
          <b>{size(data.bin.bytes)}</b>
          <ChevronRight size={16} />
        </button>
      )}
      <button className="widgetLine" onClick={() => open("large/" + d.id)}>
        {tr("Большие файлы")}
        <ChevronRight size={16} />
      </button>
      <button className="soft" onClick={() => open("volume/" + d.id)}>
        {tr("Анализ диска")}
      </button>
    </div>
  );
}
type Temp = { name: string; size: number; id: string; modified: number };
type Inventory = { rows: Temp[]; skipped: number };
export function Removable({
  drive: d,
  open,
  close,
  changed,
}: {
  drive: Source;
  open: () => void;
  close: () => void;
  changed: (out?: Outcome) => void;
}) {
  const [mode, show] = useState<"info" | "eject" | "files" | "delete" | "done">(
      "info",
    ),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [items, set] = useState<Inventory>(),
    [marks, select] = useState(new Set<string>()),
    [status, report] = useState("");
  async function run() {
    if (busy) return;
    warn("");
    wait(true);
    try {
      if (mode === "eject") {
        await call("removable_eject", { id: d.id });
        report(tr("Windows подтвердила извлечение устройства."));
        changed();
        show("done");
      } else if (mode === "delete") {
        const result = await call<Outcome>("removable_delete", {
          source: d.id,
          ids: [...marks],
        });
        report(
          tr("Удалено ") + result.success.length + tr(" из ") + marks.size,
        );
        changed(result);
        show("done");
      } else {
        set(await call<Inventory>("removable_list", { id: d.id }));
        select(new Set());
        show("files");
      }
    } catch (e) {
      warn(String(e));
    } finally {
      wait(false);
    }
  }
  const visible = (items?.rows ?? []).filter(
    (f) => mode !== "delete" || marks.has(f.id),
  );
  const selected = visible.filter((f) => marks.has(f.id));
  function cancel() {
    warn("");
    if (mode === "eject" || mode === "files") show("info");
    else if (mode === "delete") show("files");
    else close();
  }
  return (
    <Sheet
      title={name(d)}
      wide
      busy={busy}
      close={close}
      actions={
        mode === "done" ? undefined : (
          <>
            <button className="soft" disabled={busy} onClick={cancel}>
              {mode === "files" ? tr("Назад") : tr("Отмена")}
            </button>
            {mode === "info" ? (
              <>
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => show("eject")}
                >
                  {tr("Извлечь")}
                </button>
                <button className="soft accent" disabled={busy} onClick={open}>
                  {tr("Анализ диска")}
                </button>
              </>
            ) : mode === "files" ? (
              <button
                className="soft danger"
                disabled={busy || !selected.length}
                onClick={() => show("delete")}
              >
                <TrashRed size={16} />
                {tr("Удалить")}{" "}
                <span className="quantity">{selected.length}</span>
              </button>
            ) : (
              <button
                className={mode === "eject" ? "soft accent" : "soft danger"}
                disabled={busy}
                onClick={run}
              >
                {mode === "eject"
                  ? tr("Безопасно извлечь")
                  : tr("Удалить навсегда")}
              </button>
            )}
          </>
        )
      }
    >
      {mode === "info" && (
        <>
          <div className="line">
            <DriveGlyph size={32} removable />
            <span className="text">
              <b>{d.drive}</b>
              <small>
                {tr("Свободно ")}
                {size(d.free)}
                {tr(" из ")}
                {size(d.total)}
              </small>
            </span>
            <b>{d.readonly ? tr("Только чтение") : tr("Доступна запись")}</b>
          </div>
          {!d.readonly && (
            <button className="line sensorRow" onClick={run} disabled={busy}>
              <File size={19} />
              <span className="text">
                <b>{tr("Проверить временные файлы")}</b>
                <small>
                  {tr(
                    "В папке Temp в корне носителя. Только системные имена старше 30 дней.",
                  )}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          )}
          <p>
            {tr(
              "Извлечение доступно для USB-диска с одним разделом. Windows может отказать, если диск используется.",
            )}
          </p>
        </>
      )}
      {mode === "eject" && (
        <p>
          {tr(
            "Сохраните изменения и закройте файлы на этом диске. Дождитесь подтверждения Windows перед отключением устройства.",
          )}
        </p>
      )}
      {(mode === "files" || mode === "delete") && (
        <>
          {mode === "delete" && (
            <p>
              {tr(
                "Выбранные файлы будут удалены без корзины. Проверьте имена и диск.",
              )}
            </p>
          )}
          {!!items?.skipped && mode !== "delete" && (
            <p>
              {tr("Пропущено ")}
              {items.skipped}
            </p>
          )}
          {visible.length === 0 && <p>{tr("Подходящих файлов нет")}</p>}
          {visible.map((f) => (
            <label key={f.id} className="line bulkRow">
              {mode === "files" && (
                <input
                  type="checkbox"
                  checked={marks.has(f.id)}
                  onChange={(e) => {
                    const set = new Set(marks);
                    if (e.target.checked) set.add(f.id);
                    else set.delete(f.id);
                    select(set);
                  }}
                />
              )}
              <span className="text">
                <b>
                  {d.root}Temp\{f.name}
                </b>
                <small>{date(f.modified / 1e6)}</small>
              </span>
              <b>{size(f.size)}</b>
            </label>
          ))}
          {!!selected.length && (
            <p>
              {tr("Выбрано ")}
              {selected.length}{" "}
              <span className="readout">{size(sum(selected))}</span>
            </p>
          )}
        </>
      )}
      {mode === "done" && <p role="status">{status}</p>}
      {error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
