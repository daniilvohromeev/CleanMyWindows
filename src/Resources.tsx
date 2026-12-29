import { showLocation } from "./Locations";
import { HelpLink } from "./Help";
import { FolderGlyph } from "./StorageArt";
import { useEffect, useState } from "react";
import { AssetReview } from "./AssetReview";
import { Recycle } from "./Recycle";
import { Models } from "./Models";
import { Server, RefreshCw } from "./Glyphs";
import { call, size } from "./api";

import { ScrollBox } from "./Controls";
import { tr, locale } from "./i18n";

export type Diagnostic =
  "models" | "bins" | "resources" | "assets" | "mail" | "build";
type Area = {
  name: string;
  path: string;
  kind: string;
  bytes: number;
  files: number;
  skipped: number;
  limited: boolean;
  large: { name: string; bytes: number }[];
};
export type ToolProps = {
  binSource?: string;
  tool: Diagnostic;
  progress: [number, string];
  lock: (on: boolean) => void;
  done: (
    section: string,
    detail: string,
    volumes?: import("./api").VolumeChange[],
    stats?: {
      code: "thumbnails" | "build" | "models" | "recycle";
      bytes?: number;
      files?: number;
      elapsed: number;
      rows: import("./activity").Detail[];
    },
  ) => void;
  notify: (x: unknown) => void;
};
export function ResourceScreen(props: ToolProps) {
  if (props.tool === "bins") return <Recycle {...props} />;
  if (props.tool === "models") return <Models {...props} />;
  if (props.tool !== "resources") return <AssetReview {...props} />;
  return <Inventory {...props} />;
}
function Inventory({ tool, progress, lock, notify }: ToolProps) {
  const [areas, setAreas] = useState<Area[]>();

  const [working, load] = useState(false);
  const [error, warn] = useState("");
  const title = tr("Среды разработки и ИИ");
  async function scan() {
    if (working) return;
    load(true);
    lock(true);
    warn("");
    try {
      setAreas(await call<Area[]>("inspect_resources"));
    } catch (e) {
      warn(String(e));
    } finally {
      load(false);
      lock(false);
    }
  }
  useEffect(() => {
    void scan();
  }, []);
  const rows = areas;
  const labels: Record<string, string> = {
    virtual: tr("Виртуальный диск"),
    models: tr("Хранилище моделей"),
    tools: tr("Кэш разработки"),
  };
  return (
    <>
      <div className="tools">
        <b>
          {tr("Источники")}
          {rows && <span className="quantity">{rows.length}</span>}
        </b>
        <button className="soft" disabled={working} onClick={scan}>
          <RefreshCw size={16} />
          {tr("Обновить")}
        </button>
      </div>
      <small>
        {tr(
          "Только диагностика. Размер кэша или виртуального диска не означает, что весь объём можно освободить.",
        )}
      </small>
      {working || (!areas && !error) ? (
        <div className="empty analysisProgress" role="status">
          <Server size={32} />
          <b>{tr("Получаем сведения…")}</b>
          {tool === "resources" && (
            <>
              <small>
                {progress[1]} {progress[0].toLocaleString(locale())}
              </small>
              <button className="soft" onClick={() => call("stop")}>
                {tr("Остановить")}
              </button>
            </>
          )}
        </div>
      ) : (
        <ScrollBox label={title}>
          {error ? (
            <div className="empty">
              <p role="alert">{error}</p>
              <HelpLink />
            </div>
          ) : !rows?.length ? (
            <div className="empty">{tr("Нет записей")}</div>
          ) : (
            <>
              {areas?.map((area, index) => (
                <details className="resourceDetail" key={area.path}>
                  <summary>
                    <span className="text">
                      <b>{area.name}</b>
                      <small>
                        {labels[area.kind]}{" "}
                        {area.files.toLocaleString(locale())}
                      </small>
                    </span>
                    <b>{size(area.bytes)}</b>
                  </summary>
                  <div className="pathText">{area.path}</div>
                  {area.large.map((v) => (
                    <div className="line" key={v.name}>
                      <span className="text">
                        <small title={v.name}>{v.name}</small>
                      </span>
                      <b>{size(v.bytes)}</b>
                    </div>
                  ))}
                  {(area.limited || area.skipped > 0) && (
                    <small className="warn">
                      {tr("Проверено частично")}
                      {tr(" Пропущено ")}
                      {area.skipped}
                    </small>
                  )}
                  <button
                    className="link"
                    onClick={() =>
                      showLocation({ kind: "resource", index }).catch(notify)
                    }
                  >
                    <FolderGlyph open size={16} />
                    {tr("Открыть папку")}
                  </button>
                </details>
              ))}
            </>
          )}
        </ScrollBox>
      )}
    </>
  );
}
