import {
  ChevronRight,
  Copy,
  FileClock,
  FolderDown,
  HardDrive,
  Images,
  Package,
  Files,
  ScanSearch,
} from "./Glyphs";
import { tr, locale } from "./i18n";
import { size, sum, type Item } from "./api";
import { Sheet } from "./Safety";
import { isDownload, verified, type Setup } from "./fileFacts";
import type { Comparison } from "./Media";
export function FileSummary({
  items,
  names,
  series,
  installers,
  lost,
  go,
  close,
}: {
  items: Item[];
  names: Record<string, string>;
  series?: Comparison;
  installers: Map<string, Setup>;
  lost?: { files: number; bytes: number };
  go: (tab: string) => void;
  close: () => void;
}) {
  const matched = new Set(series?.groups.flat().map((m) => m.id));
  const entries = [
    ["all", Files, items],
    ["duplicates", Copy, items.filter((i) => i.group)],
    ["photos", Images, series ? items.filter((i) => matched.has(i.id)) : null],
    ["large", HardDrive, items.filter((i) => i.size >= 100 * 1024 ** 2)],
    [
      "old",
      FileClock,
      items.filter((i) => Date.now() - i.modified / 1e6 >= 180 * 86400000),
    ],
    ["downloads", FolderDown, items.filter(isDownload)],
    [
      "installers",
      Package,
      installers.size
        ? items.filter((i) => verified(installers.get(i.id)))
        : null,
    ],
    ["lost", ScanSearch, null],
  ] as const;
  return (
    <Sheet title={tr("Обзор моих файлов")} close={close} wide>
      <p>
        {tr(
          "Один файл может встречаться в нескольких категориях. В общем объёме он учтён один раз. Давность здесь определяется по дате изменения.",
        )}
      </p>
      <div className="sourceList fileInsight">
        {entries.map(([key, Icon, files]) => {
          const counts = files
            ? { files: files.length, bytes: sum(files) }
            : key === "lost"
              ? lost
              : undefined;
          return (
            <button
              className="line activityRow"
              key={key}
              onClick={() => go(key)}
            >
              <Icon size={20} />
              <span className="text">
                <b>{names[key]}</b>
                {key === "photos" && series?.limited && (
                  <small>{tr("Проверено частично")}</small>
                )}
              </span>
              {counts ? (
                <>
                  <small>{counts.files.toLocaleString(locale())}</small>
                  <b>{size(counts.bytes)}</b>
                </>
              ) : (
                <small>
                  {key === "photos"
                    ? tr("Сравнить фотографии")
                    : tr("Начать поиск")}
                </small>
              )}
              <ChevronRight size={16} />
            </button>
          );
        })}
      </div>
    </Sheet>
  );
}
