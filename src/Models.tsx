import { HelpLink } from "./Help";
import { useEffect, useState } from "react";
import { call, size } from "./api";
import { tr, locale } from "./i18n";
import { ScrollBox, Select } from "./Controls";
import { Sheet } from "./Safety";
import {
  BrainCircuit,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Search,
  ShieldPlus,
  ShieldX,
  FolderOpen,
  RefreshCw,
} from "./Glyphs";
import type { ToolProps } from "./Resources";

type Details = {
  family: string;
  parameter_size: string;
  quantization_level: string;
  format: string;
};
type Entry = {
  name: string;
  id?: string;
  digest?: string;
  size: number;
  family?: string;
  parameters?: string;
  quantization?: string;
  active: boolean;
  path?: string;
  size_vram?: number;
  shared?: boolean;
  details?: Details;
};
type Catalog = {
  layers?: Record<
    string,
    {
      count: number;
      bytes: number;
      shared: number;
      shared_bytes: number;
      incomplete: boolean;
    }
  >;
  token?: string;
  models: Entry[];
  skipped?: number;
  busy?: boolean;
};
const key = (m: Entry) => m.path || "ollama" + m.name;
const family = (m: Entry) =>
  m.family || m.details?.family || m.name.split(":")[0];
const format = (m: Entry) => m.quantization || m.details?.quantization_level;
const label = (m: Entry) =>
  [family(m), m.parameters || m.details?.parameter_size, format(m)].filter(
    Boolean,
  );
function loadHidden(): string[] {
  try {
    return JSON.parse(localStorage.getItem("cmw.models.ignored") || "[]");
  } catch {
    return [];
  }
}
export function Models({ lock, done, notify }: ToolProps) {
  const [provider, change] = useState("ollama");
  const [data, set] = useState<Catalog>(),
    [error, warn] = useState("");
  const [query, search] = useState(""),
    [order, sort] = useState("size");
  const [busy, work] = useState(true),
    [info, inspect] = useState<Entry>();
  const [hidden, hide] = useState<string[]>(loadHidden);
  const [selected, select] = useState(new Set<string>());
  const [pending, ask] = useState<Entry[]>([]),
    [results, record] = useState<{ name: string; error?: string }[]>([]);
  const [context, tokens] = useState("4096");
  const [ram, memory] = useState<number>();
  const [limit, more] = useState(60);
  const studio = provider === "studio";
  const title = studio ? "LM Studio" : "Ollama";
  const list = () => call<Catalog>(studio ? "studio_list" : "model_list");
  async function refresh() {
    warn("");
    lock(true);
    work(true);
    set(undefined);
    select(new Set());
    more(60);
    try {
      set(await list());
    } catch (e) {
      warn(String(e));
    } finally {
      work(false);
      lock(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, [provider]);
  useEffect(() => {
    if (info)
      call<{ available: number }>("monitor_sample").then(
        (r) => memory(r.available),
        () => memory(undefined),
      );
  }, [info]);
  function protect(m: Entry) {
    const k = key(m);
    const next = hidden.includes(k)
      ? hidden.filter((i) => i !== k)
      : [...hidden, k];
    hide(next);
    localStorage.setItem("cmw.models.ignored", JSON.stringify(next));
    const marked = new Set(selected);
    marked.delete(k);
    select(marked);
  }
  const rows = (data?.models ?? [])
    .filter((m) =>
      [m.name, ...label(m)]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      order === "name"
        ? a.name.localeCompare(b.name, locale())
        : order === "family"
          ? family(a).localeCompare(family(b), locale()) ||
            a.name.localeCompare(b.name)
          : b.size - a.size,
    );
  const blocked = (m: Entry) => m.active || hidden.includes(key(m));
  const chosen = rows.filter((m) => selected.has(key(m)) && !blocked(m));
  const current = pending[0];
  function start(models: Entry[]) {
    record([]);
    ask(models);
  }
  async function remove() {
    if (!current || blocked(current) || busy) return;
    const started = performance.now();
    work(true);
    lock(true);
    try {
      if (studio) await call("studio_model", { id: current.id, remove: true });
      else {
        const fresh = await list();
        if (
          !fresh.models.some(
            (m) =>
              m.name === current.name &&
              m.size === current.size &&
              m.digest === current.digest &&
              !m.active,
          )
        )
          throw tr("Модель изменилась или используется. Обновите список.");
        await call("model_remove", {
          token: fresh.token,
          digest: current.digest,
          name: current.name,
        });
      }
      record((prev) => [...prev, { name: current.name }]);
      done(title, tr("Удалено ") + 1, undefined, {
        code: "models",
        elapsed: performance.now() - started,
        bytes: studio ? current.size : 0,
        files: studio ? 1 : 0,
        rows: [
          { kind: "models", status: "ok", bytes: studio ? current.size : 0 },
        ],
      });
      set(
        (prev) =>
          prev && {
            ...prev,
            layers: undefined,
            models: prev.models.filter((m) => key(m) !== key(current)),
          },
      );
      const next = new Set(selected);
      next.delete(key(current));
      select(next);
    } catch (e) {
      record((prev) => [...prev, { name: current.name, error: String(e) }]);
      done(title, tr("Завершение не подтверждено"), undefined, {
        code: "models",
        elapsed: performance.now() - started,
        rows: [{ kind: "models", status: "unconfirmed", bytes: 0 }],
      });
    } finally {
      work(false);
      lock(false);
      ask((prev) => prev.slice(1));
    }
  }
  const layers = info ? data?.layers?.[info.name] : undefined;
  const estimate = info
    ? Math.ceil(info.size * 1.12 + Number(context) * 2 * 2 * 32 * 8 * 128)
    : 0;
  return (
    <>
      <div className="tools">
        <div className="tabs">
          {[
            ["ollama", "Ollama"],
            ["studio", "LM Studio"],
          ].map(([k, v]) => (
            <button
              key={k}
              className={k === provider ? "on" : ""}
              disabled={busy}
              onClick={() => {
                search("");
                change(k);
              }}
            >
              {v}
            </button>
          ))}
        </div>
        <label className="search">
          <Search size={16} />
          <input
            aria-label={tr("Поиск модели")}
            placeholder={tr("Поиск модели")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <Select
          label={tr("Сортировка")}
          options={{
            size: tr("По размеру"),
            name: tr("По имени"),
            family: tr("По семейству"),
          }}
          value={order}
          change={sort}
        />
        <button
          className="soft iconKey"
          aria-label={tr("Обновить")}
          disabled={busy}
          onClick={refresh}
        >
          <RefreshCw size={17} className={busy ? "spin" : ""} />
        </button>
      </div>
      <small>
        {studio
          ? tr(
              "Локальные файлы GGUF. Составные модели и файлы работающего LM Studio защищены.",
            )
          : tr(
              "Локальная служба 127.0.0.1. У моделей могут быть общие данные, объёмы не складываются.",
            )}
      </small>
      {!!data?.skipped && (
        <small>
          {tr("Пропущено ")}
          {data.skipped}
        </small>
      )}
      <ScrollBox label={title}>
        {!rows.length && (
          <div className="empty visualScan" role={error ? "alert" : "status"}>
            <BrainCircuit size={44} />
            <p>
              {error ||
                (busy ? tr("Получаем сведения…") : tr("Нет совпадений"))}
            </p>
            {error && <HelpLink />}
          </div>
        )}
        {rows.slice(0, limit).map((m) => (
          <div className="line bulkRow modelRow" key={key(m)}>
            <input
              type="checkbox"
              checked={selected.has(key(m))}
              aria-label={tr("Выбрать модель") + " " + m.name}
              disabled={busy || blocked(m)}
              onChange={() => {
                const s = new Set(selected);
                if (s.has(key(m))) s.delete(key(m));
                else s.add(key(m));
                select(s);
              }}
            />
            <button
              className="appInspect"
              aria-label={tr("Свойства") + " " + m.name}
              onClick={() => inspect(m)}
            >
              <BrainCircuit size={23} />
              <span className="text">
                <b title={m.name}>{m.name}</b>
                <small className="appMeta">
                  {blocked(m) ? (
                    <span>
                      {m.active
                        ? tr("Используется или недоступна для удаления")
                        : tr("Защищено правилом исключения")}
                    </span>
                  ) : (
                    label(m).map((text, i) => <span key={i}>{text}</span>)
                  )}
                </small>
              </span>
            </button>
            <b>{size(m.size)}</b>
            <button
              className="plain"
              aria-label={
                (hidden.includes(key(m))
                  ? tr("Снять защиту")
                  : tr("Добавить в исключения")) +
                " " +
                m.name
              }
              onClick={() => protect(m)}
            >
              {hidden.includes(key(m)) ? (
                <ShieldX size={17} />
              ) : (
                <ShieldPlus size={17} />
              )}
            </button>
            <button
              className="soft"
              disabled={busy || blocked(m)}
              onClick={() => start([m])}
              aria-label={tr("Удалить") + " " + m.name}
            >
              <Trash2 size={16} />
              {tr("Удалить")}
            </button>
          </div>
        ))}
        {rows.length > limit && (
          <button className="soft" onClick={() => more(limit + 60)}>
            {tr("Показать ещё")}
          </button>
        )}
      </ScrollBox>
      {!!chosen.length && (
        <footer>
          <b>
            {tr("Выбрано ")}
            {chosen.length}
          </b>
          <button className="link" onClick={() => select(new Set())}>
            {tr("Снять выбор")}
          </button>
          <button className="soft accent" onClick={() => start(chosen)}>
            {tr("Проверить очередь")}
          </button>
        </footer>
      )}
      {info && (
        <Sheet title={info.name} wide close={() => inspect(undefined)}>
          <div className="line">
            <BrainCircuit size={32} />
            <span className="text">
              <b>{title}</b>
              <small>{label(info).join(", ")}</small>
            </span>
            <b>{size(info.size)}</b>
          </div>
          {info.path && <div className="pathText">{info.path}</div>}
          {studio && (
            <button
              className="link"
              onClick={() =>
                call("studio_model", { id: info.id, remove: false }).catch(
                  notify,
                )
              }
            >
              <FolderOpen size={16} />
              {tr("Открыть папку")}
            </button>
          )}
          {layers && (
            <div className="modelLayers">
              <div className="helpLine">
                <span>
                  {tr("Проверено слоёв")}{" "}
                  <b className="quantity">{layers.count}</b>
                </span>
                <b>{size(layers.bytes)}</b>
              </div>
              {!!layers.shared && (
                <div className="helpLine">
                  <span>
                    {tr("Используют и другие версии")}{" "}
                    <b className="quantity">{layers.shared}</b>
                  </span>
                  <b>{size(layers.shared_bytes)}</b>
                </div>
              )}
              {layers.incomplete ? (
                <small>
                  {tr(
                    "Сопоставлена только часть моделей. Фактическая экономия неизвестна.",
                  )}
                </small>
              ) : layers.shared ? (
                <small>
                  {tr("Общие слои останутся при удалении одной версии.")}
                </small>
              ) : (
                <small>
                  {tr("Общих слоёв с другими локальными моделями не найдено.")}
                </small>
              )}
            </div>
          )}
          {!layers && !studio && !info.shared && (
            <p>
              {tr(
                "Описания локальных слоёв недоступны. Общий объём не рассчитан.",
              )}
            </p>
          )}
          {info.shared && !layers && (
            <p>
              {tr(
                "Другой тег использует те же данные. Освобождение места не гарантировано.",
              )}
            </p>
          )}
          <div className="line">
            <span className="text">
              <b>{tr("Контекст, токенов")}</b>
            </span>
            <Select
              label={tr("Контекст, токенов")}
              options={{
                2048: "2 048",
                4096: "4 096",
                8192: "8 192",
                16384: "16 384",
              }}
              value={context}
              change={tokens}
            />
          </div>
          <div className="helpLine modelMeasure">
            <span>{tr("Оценка памяти")}</span>
            <b>{size(estimate)}</b>
          </div>
          <small>
            {tr(
              "Ориентир для одного сеанса. Веса модели, 12 % на служебные данные и кэш ключей и значений для 32 слоёв, 8 голов по 128 элементов в FP16. Реальная архитектура может отличаться.",
            )}
          </small>
          <div className="helpLine modelMeasure">
            <span>{tr("Свободная память")}</span>
            <b>{ram != null ? size(ram) : tr("Нет данных")}</b>
          </div>
          <small>
            {info.size_vram
              ? tr("Сейчас в видеопамяти") + " " + size(info.size_vram)
              : tr(
                  "Доступная видеопамять не измерена. Запуск модели не проверялся.",
                )}
          </small>
        </Sheet>
      )}
      {current && (
        <Sheet
          title={tr("Удалить локальную модель?")}
          close={() => ask([])}
          busy={busy}
          actions={
            <>
              <button className="soft" disabled={busy} onClick={() => ask([])}>
                {pending.length > 1 ? tr("Остановить очередь") : tr("Отмена")}
              </button>
              <button
                className="soft danger"
                disabled={busy || blocked(current)}
                onClick={remove}
              >
                {busy ? tr("Обработка…") : tr("Удалить навсегда")}
              </button>
            </>
          }
        >
          <div className="pathText">
            {current.name} <span className="readout">{size(current.size)}</span>
          </div>
          <p>
            {studio
              ? tr(
                  "Будет удалён только указанный локальный файл GGUF. Восстановление возможно лишь из другой копии.",
                )
              : tr(
                  "Ollama удалит выбранную модель. Локальные изменения могут быть потеряны. Для повторной загрузки может понадобиться интернет.",
                )}
          </p>
          {current.path && <small className="pathText">{current.path}</small>}
          {pending.length > 1 && (
            <p>
              {tr("Ожидают отдельного подтверждения")} {pending.length - 1}
            </p>
          )}
        </Sheet>
      )}
      {!current && results.length > 0 && (
        <Sheet title={title} close={() => record([])}>
          {results.map((r) => (
            <div key={r.name} className="line">
              {r.error ? <AlertCircle size={21} /> : <CheckCircle2 size={21} />}
              <span className="text">
                <b>{r.name}</b>
                <small>{r.error || tr("Готово")}</small>
              </span>
            </div>
          ))}
        </Sheet>
      )}
    </>
  );
}
