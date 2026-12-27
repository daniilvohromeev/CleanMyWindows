import { useEffect, useState } from "react";
import { DriveGlyph, FolderGlyph } from "./StorageArt";
import { ChevronRight } from "./Glyphs";
import { tr } from "./i18n";
import { call, size } from "./api";
import type { DiskPage, Row } from "./lensModel";
import { Sheet } from "./Safety";
type Space = {
  allocated: number;
  logical: number;
  eligible: number;
  partial: boolean;
  cleanup_known: boolean;
  checked: number;
};
type Props = {
  root: DiskPage;
  title: string;
  capacity: number;
  used: number;
  marks: Map<number, { row: Row; path: string }>;
  enabled: boolean;
};
export function DiskUsage({
  root,
  title,
  capacity,
  used,
  marks,
  enabled,
}: Props) {
  const [expanded, show] = useState(false);
  const [data, set] = useState<Space>();
  const [error, warn] = useState("");
  const folder = !!root.source?.folder;
  const logical = [...marks.values()].reduce((s, t) => s + t.row.bytes, 0);
  const total = folder ? root.current.bytes : capacity;
  const taken = folder ? total : Math.max(0, Math.min(used, total));
  const selected = Math.min(
    taken,
    folder ? logical : (data?.allocated ?? logical),
  );
  const possible = folder ? 0 : Math.min(data?.eligible ?? 0, taken - selected);
  const rows = [
    {
      label: tr("Остальные данные"),
      value: taken - selected - possible,
      paint: "var(--usage-used)",
    },
    {
      label: tr("Возможная очистка"),
      value: possible,
      paint: "var(--usage-clean)",
    },
    { label: tr("Выбрано"), value: selected, paint: "var(--usage-selection)" },
    { label: tr("Свободно"), value: total - taken, paint: "var(--usage-free)" },
  ].filter((_, i) => !folder || i === 0 || i === 2);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    set(undefined);
    warn("");
    if (!expanded) return;
    call<Space>("disk_usage", {
      token: root.token,
      ids: [...marks.keys()],
    }).then(
      (r) => {
        if (active) set(r);
      },
      (e) => {
        if (active) warn(String(e));
      },
    );
    return () => {
      active = false;
    };
  }, [expanded, marks, root.token, enabled]);
  const bar = (
    <span className="spaceBar" aria-hidden>
      {rows.map((r) => (
        <i
          style={{
            width: (100 * r.value) / (total || 1) + "%",
            background: r.paint,
          }}
          key={r.label}
        />
      ))}
    </span>
  );
  return (
    <>
      <button
        className="lensCapacity usageButton"
        aria-label={tr("Распределение места")}
        disabled={!enabled}
        onClick={() => show(true)}
      >
        <div>
          {folder ? <FolderGlyph size={21} /> : <DriveGlyph size={21} />}
          <b title={folder ? root.path : title}>
            {folder ? tr("Папка") : title}
          </b>
          <small>
            {folder || !enabled
              ? size(root.current.bytes)
              : size(taken) + tr(" из ") + size(total)}
          </small>
          {enabled && <ChevronRight size={14} />}
        </div>
        {bar}
      </button>
      {expanded && (
        <Sheet title={tr("Распределение места")} close={() => show(false)} wide>
          <div className="usageTitle">
            <b>{folder ? root.path : title}</b>
            <b>{size(total)}</b>
          </div>
          {bar}
          {rows.map((r, i) => (
            <div className="line usageLine" key={r.label}>
              <i style={{ background: r.paint }} />
              <span className="text">{r.label}</span>
              <b>
                {i === 1 && !folder && !data?.cleanup_known
                  ? tr("Не проверялось")
                  : size(r.value)}
              </b>
            </div>
          ))}
          {error ? (
            <p className="warn">{error}</p>
          ) : data ? (
            <>
              <p>
                {tr("Выбрано по размеру файлов")} {size(logical)}
                <br />
                {tr("Оценка на диске без общих жёстких ссылок")}{" "}
                {size(data.allocated)}
              </p>
              {data.partial && (
                <p className="warn">
                  {tr(
                    "Неполная оценка. Часть файлов недоступна, изменилась или превышен лимит измерения.",
                  )}
                </p>
              )}
              <small>
                {folder
                  ? tr(
                      "Шкала относится только к выбранной папке и показывает логические размеры файлов.",
                    )
                  : tr(
                      "Шкала показывает место на томе. Выбранные файлы учитываются один раз. Возможная очистка включает только доступные служебные файлы из последней проверки, вне текущего выбора.",
                    )}
              </small>
            </>
          ) : (
            <p>{tr("Измеряем занятое место…")}</p>
          )}
        </Sheet>
      )}
    </>
  );
}
