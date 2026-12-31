import {
  DiskProgress,
  diskChannel,
  diskRead,
  type DiskSample,
} from "./DiskProgress";
import { showLocation } from "./Locations";
import { Cloud, RefreshCw } from "./Glyphs";
import { tr, locale } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { call, size } from "./api";
import type { Row, DiskPage } from "./lensModel";

type Preview = {
  changes?: {
    added: number;
    changed: number;
    removed: number;
    examples: string[];
    root: DiskPage;
    parent: DiskPage;
  };
  entries?: { item: Row; path: string }[];
  allocated?: number | null;
  ticket: string;
  path: string;
  item: Row;
  folders: number;
};
export type Deleted = {
  before?: number | null;
  after?: number | null;
  root: DiskPage;
  parent: DiskPage;
  files: number;
  folders: number;
  bytes: number;
  error?: string | null;
  failed_path?: string | null;
  remaining?: number[];
};

export function DiskAction({
  item,
  refreshed,
  cloud,
  batch,
  view,
  unmark,
  path,
  token,
  remove,
  close,
  changed,
  cancelled,
  onWriting,
}: {
  item: Row;
  refreshed: (
    root: DiskPage,
    parent: DiskPage,
    entries: NonNullable<Preview["entries"]>,
  ) => void;
  cloud?: (path: string) => void;
  batch?: number[];
  view: number;
  unmark: (id: number) => void;
  path: string;
  token: string;
  remove: boolean;
  close: () => void;
  changed: (v: Deleted) => void;
  cancelled: () => void;
  onWriting?: (busy: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [review, setReview] = useState<Preview>();
  const [space, measure] = useState<{ allocated: number; partial: boolean }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitted = useRef(false);
  const [attempt, repeat] = useState(0);
  const [remaining, keep] = useState<number[]>();
  const [incomplete, setIncomplete] = useState<Deleted>();
  const [sample, progress] = useState<DiskSample>({
    phase: "review",
    done: 0,
    total: 0,
  });
  const preparing = remove && !review && !error;
  const running = preparing || busy;
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLButtonElement>(".buttons button")?.focus({
      preventScroll: true,
    });
    return () => d.close();
  }, []);
  useEffect(() => {
    const stop = remove
      ? diskRead(
          (request, active) =>
            call<Preview>("disk_prepare_delete", {
              token,
              ids: remaining ?? batch ?? [item.id],
              view: batch ? view : null,
              request,
              progress: diskChannel((s) => {
                if (active() && !submitted.current) progress(s);
              }),
            }),
          (data) => {
            if (data.changes)
              refreshed(
                data.changes.root,
                data.changes.parent,
                data.entries ?? [],
              );
            setReview(data);
          },
          setError,
        )
      : !item.cloud
        ? diskRead(
            (request) =>
              call<{ allocated: number; partial: boolean }>("disk_usage", {
                token,
                ids: [item.id],
                request,
                cleanup: false,
              }),
            measure,
            setError,
          )
        : undefined;
    return stop;
  }, [attempt]);
  function retry() {
    submitted.current = false;
    setReview(undefined);
    setIncomplete(undefined);
    setError("");
    progress({ phase: "review", done: 0, total: 0 });
    repeat((last) => last + 1);
    ref.current
      ?.querySelector<HTMLButtonElement>(".buttons button")
      ?.focus({ preventScroll: true });
  }
  function dismiss() {
    if (busy) return;
    if (preparing) cancelled();
    close();
  }
  async function accept() {
    if (!review || submitted.current || error) return;
    submitted.current = true;
    progress({
      phase: "checking",
      done: 0,
      total: review.item.files + review.folders,
    });
    setBusy(true);
    onWriting?.(true);
    try {
      const result = await call<Deleted>("disk_delete", {
        token,
        ticket: review.ticket,
        progress: diskChannel(progress),
      });
      if (result.error) {
        if (result.remaining?.length) keep(result.remaining);
        if (result.files || result.folders) changed(result);
        setIncomplete(result);
        setError(tr(result.error));
        setBusy(false);
        return;
      }
      changed(result);
      close();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    } finally {
      onWriting?.(false);
    }
  }
  async function reveal(id: number) {
    if (busy) return;
    try {
      await showLocation({ kind: "disk", token, id });
    } catch (e) {
      setError(String(e));
      setReview(undefined);
    }
  }
  const title = busy
    ? batch
      ? tr("Удаление выбранных объектов")
      : item.folder
        ? tr("Удаление папки")
        : tr("Удаление файла")
    : error && remove
      ? incomplete && (incomplete.files || incomplete.folders)
        ? tr("Удаление прервано")
        : submitted.current
          ? tr("Не удалось завершить удаление")
          : tr("Не удалось проверить содержимое")
      : batch
        ? tr("Проверить выбор")
        : remove
          ? item.folder
            ? tr("Удалить папку со всем содержимым?")
            : tr("Удалить файл?")
          : tr("Сведения");
  const row = review?.item ?? item;
  const folders =
    review?.folders ??
    (preparing && sample.total > row.files
      ? sample.total - row.files
      : undefined);
  return (
    <dialog
      ref={ref}
      className="diskAction"
      data-batch={batch ? "" : undefined}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <h2>{title}</h2>
      {incomplete?.failed_path ? (
        <div className="diskPath diskFailedPath">{incomplete.failed_path}</div>
      ) : batch ? (
        review && !error ? (
          <div className="review batchReview">
            {review?.entries?.map((entry) => (
              <div key={entry.item.id} className="line">
                <div className="text">
                  <button
                    className="reviewPath"
                    disabled={busy}
                    onClick={() => reveal(entry.item.id)}
                    title={tr("Показать в папке")}
                  >
                    <b>{entry.path}</b>
                  </button>
                  <small className="factLine">
                    <span>{size(entry.item.bytes)}</span>
                    {entry.item.folder && (
                      <span>
                        {tr("Файлов ")}
                        {entry.item.files.toLocaleString(locale())}
                      </span>
                    )}
                  </small>
                </div>
                <button
                  className="link"
                  disabled={busy}
                  aria-label={tr("Снять выбор") + " " + entry.path}
                  onClick={() => unmark(entry.item.id)}
                >
                  {tr("Снять выбор")}
                </button>
              </div>
            ))}
          </div>
        ) : null
      ) : (
        <button
          className="diskPath reviewPath"
          disabled={running || !!item.cloud || !!incomplete}
          onClick={() => reveal(item.id)}
        >
          {review?.path ?? path}
        </button>
      )}
      {batch && !review ? (
        <b className="factLine diskSelectionCount">
          {tr("Выбрано")} {(remaining ?? batch).length.toLocaleString(locale())}
        </b>
      ) : (
        !incomplete && (
          <b className="factLine">
            <span>{size(row.bytes)}</span>
            {row.folder && (
              <span>
                {tr("Файлов ")}
                {row.files.toLocaleString(locale())}
              </span>
            )}
            {row.folder && folders !== undefined && (
              <span>
                {tr("Папок ")}
                {folders.toLocaleString(locale())}
              </span>
            )}
          </b>
        )
      )}
      {!remove && (
        <div className="diskProperties">
          <small>
            {row.folder
              ? tr("Папка")
              : row.name.split(".").at(-1)?.toUpperCase() || tr("Файлы")}
          </small>
          {!!row.modified && (
            <small>
              {tr("Изменено")}{" "}
              {new Date(row.modified / 1e6).toLocaleString(locale())}
            </small>
          )}
          {space && (
            <small>
              {tr("Оценка на диске без общих жёстких ссылок")}{" "}
              {space.partial ? "≥ " : ""}
              {size(space.allocated)}
            </small>
          )}
          {!!row.cloud && (
            <small>
              {tr("Пропущены облачные объекты")} {row.cloud}.{" "}
              {tr("Содержимое не скачивалось.")}
            </small>
          )}
          {error && <small className="warn">{error}</small>}
        </div>
      )}
      {!busy && !error && review?.changes && (
        <div className="diskChanges" role="status">
          <b>{tr("Содержимое обновлено")}</b>
          <div className="factLine">
            {!!review.changes.added && (
              <span>
                {tr("Добавлено")}{" "}
                {review.changes.added.toLocaleString(locale())}
              </span>
            )}
            {!!review.changes.changed && (
              <span>
                {tr("Изменено")}{" "}
                {review.changes.changed.toLocaleString(locale())}
              </span>
            )}
            {!!review.changes.removed && (
              <span>
                {tr("Отсутствует")}{" "}
                {review.changes.removed.toLocaleString(locale())}
              </span>
            )}
          </div>
          {review.changes.examples.map((example) => (
            <small key={example} title={example}>
              {!batch && example.startsWith(review.path + "\\")
                ? example.slice(review.path.length + 1)
                : example}
            </small>
          ))}
        </div>
      )}
      {!busy && !error && !review?.changes && review?.allocated != null && (
        <p>
          {tr("Оценка на диске без общих жёстких ссылок")}{" "}
          {size(review.allocated)}
        </p>
      )}
      {running ? (
        <DiskProgress key={sample.phase} sample={sample} />
      ) : remove ? (
        error ? (
          <>
            {incomplete && review && (
              <b className="factLine diskOutcome">
                {tr("Удалено")}{" "}
                {(incomplete.files + incomplete.folders).toLocaleString(
                  locale(),
                )}
                {tr(" из ")}
                {(review.item.files + review.folders).toLocaleString(locale())}
              </b>
            )}
            <p role="alert" className="warn">
              {error}
            </p>
          </>
        ) : (
          <p role="status">
            {batch
              ? tr(
                  "Выбранные объекты и содержимое папок будут удалены навсегда, без корзины.",
                )
              : tr(
                  "Объект будет удалён навсегда, без корзины. Отменить удаление нельзя.",
                )}
          </p>
        )
      ) : (
        item.blocked && <p>{tr(item.blocked)}</p>
      )}
      {!busy && (
        <div className="buttons">
          <button className="soft" autoFocus onClick={dismiss}>
            {remove && !error ? tr("Отмена") : tr("Закрыть")}
          </button>
          {!!row.cloud && cloud && (
            <button
              className="soft"
              onClick={() => {
                close();
                cloud(path);
              }}
            >
              <Cloud size={15} />
              {tr("Открыть облако")}
            </button>
          )}
          {error && (
            <button className="soft" onClick={retry}>
              <RefreshCw size={15} />
              {batch
                ? tr("Проверить выбор")
                : item.folder
                  ? tr("Проверить папку")
                  : tr("Проверить файл")}
            </button>
          )}
          {remove && !error && (
            <button
              className="soft danger"
              disabled={!review || busy}
              onClick={accept}
            >
              {tr("Удалить навсегда")}
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}
