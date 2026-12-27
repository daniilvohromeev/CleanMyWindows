import { FolderGlyph } from "./StorageArt";
import { useEffect, useState } from "react";
import { HardDrive, Trash2, Boxes, Server, RefreshCw } from "lucide-react";
import { call, size } from "./api";
import { Sheet } from "./Safety";
import { ScrollBox } from "./Controls";
import { tr, locale } from "./i18n";

export type Diagnostic = "models" | "bins" | "resources";
type Model = { name: string; digest: string; size: number; active: boolean };
type Models = { models: Model[]; token: string };
type Bin = { source: string; drive: string; count: number; bytes: number };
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
export function ResourceScreen({
  tool,
  progress,
  lock,
  done,
  notify,
}: {
  tool: Diagnostic;
  progress: [number, string];
  lock: (on: boolean) => void;
  done: (section: string, detail: string) => void;
  notify: (x: unknown) => void;
}) {
  const [models, setModels] = useState<Models>();
  const [areas, setAreas] = useState<Area[]>();
  const [bins, setBins] = useState<Bin[]>();
  const [pending, ask] = useState<Bin | Model>();
  const [working, load] = useState(false);
  const [error, warn] = useState("");
  const title =
    tool === "models"
      ? tr("Модели Ollama")
      : tool === "resources"
        ? tr("Среды разработки и ИИ")
        : tr("Корзина Windows");
  async function scan() {
    if (working) return;
    load(true);
    lock(true);
    warn("");
    try {
      if (tool === "bins") setBins(await call<Bin[]>("bin_list"));
      else if (tool === "models") setModels(await call<Models>("model_list"));
      else setAreas(await call<Area[]>("inspect_resources"));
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
  async function act() {
    if (!pending || working) return;
    load(true);
    lock(true);
    warn("");
    try {
      if ("digest" in pending) {
        await call("model_remove", {
          token: models?.token,
          digest: pending.digest,
          name: pending.name,
        });
        done(title, pending.name);
        setModels(await call<Models>("model_list"));
      } else {
        const next = await call<Bin>("empty_bin", { source: pending.source });
        const detail =
          pending.drive +
          " · " +
          tr("Удалено: ") +
          Math.max(0, pending.count - next.count);
        done(title, detail);
        setBins((prev) =>
          prev?.map((row) => (row.source === next.source ? next : row)),
        );
      }
    } catch (e) {
      warn(String(e));
      setModels(undefined);
      setBins(undefined);
    } finally {
      load(false);
      lock(false);
      ask(undefined);
    }
  }
  const rows =
    tool === "models" ? models?.models : tool === "bins" ? bins : areas;
  const labels: Record<string, string> = {
    virtual: tr("Виртуальный диск"),
    models: tr("Хранилище моделей"),
    tools: tr("Кэш разработки"),
  };
  return (
    <>
      <div className="tools">
        <b>
          {title}
          {rows ? " · " + rows.length : ""}
        </b>
        <button className="soft" disabled={working} onClick={scan}>
          <RefreshCw size={16} />
          {tr("Обновить")}
        </button>
      </div>
      <small>
        {tool === "bins"
          ? tr(
              "Содержимое уже в корзине. Обычная очистка не отправляет сюда файлы.",
            )
          : tool === "models"
            ? tr(
                "Локальная служба 127.0.0.1. У моделей могут быть общие данные, объёмы не складываются.",
              )
            : tr(
                "Только диагностика. Размер кэша или виртуального диска не означает, что весь объём можно освободить.",
              )}
      </small>
      {working && !pending ? (
        <div className="empty analysisProgress">
          <Server size={32} />
          <b>{tr("Получаем сведения…")}</b>
          {tool === "resources" && (
            <>
              <small>
                {progress[1]} · {progress[0].toLocaleString(locale())}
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
              <p>{error}</p>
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
                        {labels[area.kind]} ·{" "}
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
                      {tr(" · Пропущено: ")}
                      {area.skipped}
                    </small>
                  )}
                  <button
                    className="link"
                    onClick={() =>
                      call("show_resource", { index }).catch(notify)
                    }
                  >
                    <FolderGlyph open size={16} />
                    {tr("Открыть папку")}
                  </button>
                </details>
              ))}
              {models?.models.map((m) => (
                <div key={m.name} className="line">
                  <Boxes size={22} />
                  <span className="text">
                    <b>{m.name}</b>
                    <small>
                      {m.active
                        ? tr("Используется или недоступна для удаления")
                        : tr("На этом ПК")}
                    </small>
                  </span>
                  <b>{size(m.size)}</b>
                  <button
                    className="soft"
                    aria-label={tr("Удалить") + " " + m.name}
                    disabled={m.active || working}
                    onClick={() => ask(m)}
                  >
                    <Trash2 size={16} />
                    {tr("Удалить")}
                  </button>
                </div>
              ))}
              {bins?.map((b) => (
                <div key={b.source} className="line">
                  <HardDrive size={21} />
                  <span className="text">
                    <b>{b.drive}</b>
                    <small>
                      {tr("Объектов: ")}
                      {b.count.toLocaleString(locale())}
                    </small>
                  </span>
                  <b>{size(b.bytes)}</b>
                  <button
                    className="soft"
                    aria-label={tr("Очистить") + " " + b.drive}
                    disabled={!b.count || working}
                    onClick={() => ask(b)}
                  >
                    {tr("Очистить")}
                  </button>
                </div>
              ))}
            </>
          )}
        </ScrollBox>
      )}
      {pending && (
        <Sheet
          title={
            "digest" in pending
              ? tr("Удалить локальную модель?")
              : tr("Очистить корзину этого диска?")
          }
          busy={working}
          close={() => ask(undefined)}
          actions={
            <>
              <button
                className="soft"
                disabled={working}
                onClick={() => ask(undefined)}
              >
                {tr("Отмена")}
              </button>
              <button className="soft danger" disabled={working} onClick={act}>
                {working ? tr("Обработка…") : tr("Удалить навсегда")}
              </button>
            </>
          }
        >
          {"digest" in pending ? (
            <>
              <div className="pathText">
                {pending.name} · {size(pending.size)}
              </div>
              <p>
                {tr(
                  "Ollama удалит выбранную модель. Локальные изменения могут быть потеряны. Для повторной загрузки может понадобиться интернет.",
                )}
              </p>
            </>
          ) : (
            <>
              <div className="pathText">
                {pending.drive} · {pending.count} · {size(pending.bytes)}
              </div>
              <p>
                {tr(
                  "Windows запросит подтверждение очистки всей корзины этого диска. Действие нельзя отменить.",
                )}
              </p>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}
